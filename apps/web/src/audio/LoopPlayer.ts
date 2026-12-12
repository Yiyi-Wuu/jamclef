// Plays a loop and its layers together, in sync, on repeat (the "mix").
//
// How it works:
// - Each track (the loop, and every recorded layer) is an AudioBuffer of exactly
//   one loop length. An AudioBufferSourceNode with `loop = true` repeats it
//   sample-exactly, with no gap, because the audio hardware does the repeating.
// - All tracks start at the same AudioContext time, so they stay in sync.
// - Each track goes through its own GainNode, which sets its volume and mute,
//   times its loudness-matching gain (loudness.ts).
// - A source node can only be started once, so every Play creates new ones.
// - When playback starts is decided by chooseStartTime() in timing.ts.
// - The metronome is a hidden click track that loops along with the mix. Its
//   volume turns it on and off, including just for a count-in.
// - An uploaded layer keeps its whole file (`fullAudio`). Its buffer is the
//   one-loop window starting at `audioStart`. Moving an upload slides this
//   window, with silence where it runs off either end of the file, so fresh
//   audio comes in instead of the same audio wrapping round.
// - A recorded take's audio is moved by its offset, which rotates it round
//   the loop. Uploads keep an offset of 0.
// - Any layer can be trimmed to a window on the loop's timeline that stays put while the
//   audio moves. The player plays a copy with both built in (see renderClip)
//   and keeps the original so both can be changed again.
// - snapshot() and restore() save and bring back the whole mix, for undo.
//   Restoring re-adds deleted layers through addLayer(), so they join a
//   playing mix in sync like any new layer.
// - level() reads how loud a track is right now, for its meter. The first
//   call adds an AnalyserNode as a side branch after the track's GainNode; it
//   only listens, so it changes nothing about what plays or when.
import { createLayerBuffer } from "./layerBuffer";
import { meterLevel } from "./meter";
import { wrapTime } from "./layerOffset";
import { chooseStartTime } from "./timing";
import { clampTrim, isTrimmed, renderClip, type Trim } from "./trim";
import { audioStartRange, clampAudioStart } from "./uploadLayer";

export const LOOP_TRACK_ID = "loop";

/** What the page needs to show a track's controls. */
export interface TrackInfo {
  id: string;
  name: string;
  volume: number;
  muted: boolean;
  /**
   * How far the track's audio has been moved later, in seconds, from 0 up to
   * the loop length. The audio rotates: what goes past the end comes round.
   * Always 0 for uploads, which slide with `audioStart` instead.
   */
  offset: number;
  /** The part of the loop's timeline where the track plays, in seconds. */
  trimStart: number;
  trimEnd: number;
  /** One loop of the layer's audio, untrimmed. */
  buffer: AudioBuffer;
  /** For uploads: the whole file, mono. Null for recorded takes. */
  fullAudio: Float32Array | null;
  /**
   * Where `buffer` starts in `fullAudio`, in seconds. Negative means the song
   * begins that long after bar 1. Always 0 for takes.
   */
  audioStart: number;
}

interface Track extends TrackInfo {
  /** What actually plays: `buffer`, or a trimmed copy of it. */
  playBuffer: AudioBuffer;
  gain: GainNode;
  /** Brings the track to a matched loudness. Multiplies `volume`. */
  loudnessGain: number;
  source: AudioBufferSourceNode | null;
  /** Listens for the meter. Made on the first level() call. */
  analyser: AnalyserNode | null;
  /** Reused for each level() reading. */
  meterSamples: Float32Array<ArrayBuffer> | null;
}

/** Everything needed to put one track back as it was, for undo. */
export interface TrackState {
  id: string;
  name: string;
  buffer: AudioBuffer;
  fullAudio: Float32Array | null;
  audioStart: number;
  volume: number;
  muted: boolean;
  offset: number;
  trimStart: number;
  trimEnd: number;
  loudnessGain: number;
}

/** The whole mix at one moment, in track order. */
export type MixSnapshot = readonly TrackState[];

/** Samples per meter reading: about 20 ms at 48 kHz, close to one screen frame. */
const METER_WINDOW = 1024;

// How quickly volume changes take effect. A tiny fade avoids clicks.
const VOLUME_SMOOTHING_SECONDS = 0.01;

export class LoopPlayer {
  private readonly tracks = new Map<string, Track>();
  private startedAt: number | null = null;
  private soundStartedAt: number | null = null;
  private clickTrack: Track | null = null;
  private metronomeOn = false;

  constructor(
    private readonly context: AudioContext,
    loopBuffer: AudioBuffer,
    loopName = "Loop",
  ) {
    this.addTrack(LOOP_TRACK_ID, loopName, loopBuffer);
  }

  get audioContext(): AudioContext {
    return this.context;
  }

  /** The audio clock, in seconds. */
  get currentTime(): number {
    return this.context.currentTime;
  }

  /**
   * The audio-clock time of the mix's first bar 1, or null when stopped.
   * All bar and beat math counts from here.
   */
  get startTime(): number | null {
    return this.startedAt;
  }

  /**
   * The audio-clock time the sound began, or null when stopped. Earlier than
   * startTime when playback began with a lead-in (see play()).
   */
  get soundStartTime(): number | null {
    return this.soundStartedAt;
  }

  get isPlaying(): boolean {
    return this.startedAt !== null;
  }

  /** Length of one loop in seconds. */
  get loopDuration(): number {
    return this.loopTrack().buffer.duration;
  }

  /** Length of one loop in samples. Every layer must be exactly this long. */
  get loopFrames(): number {
    return this.loopTrack().buffer.length;
  }

  /** Whether the metronome clicks through the whole mix, not just count-ins. */
  get metronome(): boolean {
    return this.metronomeOn;
  }

  /** Gives the player one loop of clicks to use as the metronome (see click.ts). */
  setClickBuffer(buffer: AudioBuffer): void {
    if (buffer.length !== this.loopFrames) {
      throw new Error(`Click is ${buffer.length} samples, but the loop is ${this.loopFrames}`);
    }
    if (this.clickTrack) {
      this.stopSource(this.clickTrack);
      this.clickTrack.gain.disconnect();
    }
    this.clickTrack = this.createTrack("click", "Click", buffer);
    this.clickTrack.gain.gain.value = this.metronomeOn ? 1 : 0;
    if (this.startedAt !== null) this.startInSync(this.clickTrack, this.startedAt);
  }

  /** Turns the metronome on or off. This also ends any count-in clicks. */
  setMetronome(on: boolean): void {
    this.metronomeOn = on;
    const gain = this.clickTrack?.gain.gain;
    if (!gain) return;
    gain.cancelScheduledValues(this.context.currentTime);
    gain.setTargetAtTime(on ? 1 : 0, this.context.currentTime, VOLUME_SMOOTHING_SECONDS);
  }

  /**
   * Clicks from now until `until` (AudioContext time), even with the
   * metronome off. Used for count-ins.
   */
  clickUntil(until: number): void {
    const gain = this.clickTrack?.gain.gain;
    if (!gain || this.metronomeOn) return;
    gain.cancelScheduledValues(this.context.currentTime);
    gain.setValueAtTime(1, this.context.currentTime);
    gain.setValueAtTime(0, until);
  }

  /**
   * How loud a track is right now, after its volume and mute, from 0 to 1.
   * For meters, read once per screen frame.
   */
  level(id: string): number {
    const track = this.tracks.get(id);
    if (!track) return 0;
    if (!track.analyser || !track.meterSamples) {
      track.analyser = this.context.createAnalyser();
      track.analyser.fftSize = METER_WINDOW;
      track.gain.connect(track.analyser);
      track.meterSamples = new Float32Array(METER_WINDOW);
    }
    track.analyser.getFloatTimeDomainData(track.meterSamples);
    return meterLevel(track.meterSamples);
  }

  getTracks(): TrackInfo[] {
    return [...this.tracks.values()].map(
      ({ id, name, volume, muted, offset, trimStart, trimEnd, buffer, fullAudio, audioStart }) => ({
        id,
        name,
        volume,
        muted,
        offset,
        trimStart,
        trimEnd,
        buffer,
        fullAudio,
        audioStart,
      }),
    );
  }

  /**
   * Adds a layer. If the mix is playing, the layer joins in sync.
   * For an upload, pass the whole file as `fullAudio` so it can be slid later;
   * `buffer` is then its first loop.
   */
  addLayer(
    id: string,
    name: string,
    buffer: AudioBuffer,
    fullAudio: Float32Array | null = null,
  ): void {
    if (this.tracks.has(id)) throw new Error(`Track "${id}" already exists`);
    if (buffer.length !== this.loopFrames) {
      throw new Error(`Layer is ${buffer.length} samples, but the loop is ${this.loopFrames}`);
    }
    const track = this.addTrack(id, name, buffer);
    track.fullAudio = fullAudio;
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
  }

  /**
   * Slides an uploaded layer's audio: bar 1 then plays the file from `seconds`
   * in. Negative starts the song that long after bar 1. Parts of the loop
   * before or after the file are silent, and some of the song always stays
   * in the loop (see audioStartRange). Does nothing for recorded takes, which
   * have no extra audio.
   */
  setAudioStart(id: string, seconds: number): void {
    const track = this.tracks.get(id);
    if (!track?.fullAudio) return;
    const rate = this.context.sampleRate;
    const range = audioStartRange(track.fullAudio.length / rate, this.loopDuration);
    const start = clampAudioStart(seconds, range);
    track.audioStart = start;
    track.buffer = createLayerBuffer(
      this.context,
      track.fullAudio,
      Math.round(start * rate),
      this.loopFrames,
    );
    this.refreshPlayBuffer(track);
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
  }

  /**
   * Moves a layer's audio later by `offset` seconds (negative moves it
   * earlier). It rotates round the loop; the trim window stays where it is.
   * While playing, the layer switches to its new position at the next
   * scheduled moment, so there is no gap or overlap in the sound.
   * Does nothing for uploads, which are moved with setAudioStart.
   */
  setOffset(id: string, offset: number): void {
    const track = this.tracks.get(id);
    if (!track || id === LOOP_TRACK_ID || track.fullAudio) return;
    track.offset = wrapTime(offset, this.loopDuration);
    this.refreshPlayBuffer(track);
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
  }

  /**
   * Keeps only `start` to `end` (seconds into the layer's own audio) and
   * silences the rest. Pass 0 and the loop length to undo the trim.
   */
  setTrim(id: string, start: number, end: number): void {
    const track = this.tracks.get(id);
    if (!track || id === LOOP_TRACK_ID) return;
    const trim = clampTrim(start, end, this.loopDuration);
    track.trimStart = trim.start;
    track.trimEnd = trim.end;
    this.refreshPlayBuffer(track);
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
  }

  /** Rebuilds what a track plays from its buffer, move and trim. */
  private refreshPlayBuffer(track: Track): void {
    const trim = { start: track.trimStart, end: track.trimEnd };
    const unchanged = track.offset === 0 && !isTrimmed(trim, this.loopDuration);
    track.playBuffer = unchanged ? track.buffer : this.clipCopy(track.buffer, trim, track.offset);
  }

  rename(id: string, name: string): void {
    const track = this.tracks.get(id);
    if (track) track.name = name;
  }

  /** The whole mix as it is now. Audio buffers are shared, not copied. */
  snapshot(): MixSnapshot {
    return [...this.tracks.values()].map((track) => ({
      id: track.id,
      name: track.name,
      buffer: track.buffer,
      fullAudio: track.fullAudio,
      audioStart: track.audioStart,
      volume: track.volume,
      muted: track.muted,
      offset: track.offset,
      trimStart: track.trimStart,
      trimEnd: track.trimEnd,
      loudnessGain: track.loudnessGain,
    }));
  }

  /**
   * Puts the mix back as it was in `snapshot`: removes layers added since,
   * re-adds deleted ones, restores every setting and the track order.
   */
  restore(snapshot: MixSnapshot): void {
    const keep = new Set(snapshot.map((state) => state.id));
    for (const id of [...this.tracks.keys()]) {
      if (!keep.has(id)) this.removeLayer(id);
    }
    for (const state of snapshot) {
      if (!this.tracks.has(state.id)) {
        this.addLayer(state.id, state.name, state.buffer, state.fullAudio);
      }
      this.rename(state.id, state.name);
      if (state.fullAudio) this.setAudioStart(state.id, state.audioStart);
      else this.setOffset(state.id, state.offset);
      this.setTrim(state.id, state.trimStart, state.trimEnd);
      this.setVolume(state.id, state.volume);
      this.setMuted(state.id, state.muted);
      this.setLoudnessGain(state.id, state.loudnessGain);
    }
    // A Map lists in the order entries were added, so rebuild it in the
    // snapshot's order to put a re-added layer back in its old place.
    const ordered = snapshot.flatMap((state) => this.tracks.get(state.id) ?? []);
    this.tracks.clear();
    for (const track of ordered) this.tracks.set(track.id, track);
  }

  removeLayer(id: string): void {
    const track = this.tracks.get(id);
    if (!track || id === LOOP_TRACK_ID) return;
    this.stopSource(track);
    track.gain.disconnect();
    this.tracks.delete(id);
  }

  /** Sets a track's volume, from 0 (silent) to 1 (full). */
  setVolume(id: string, volume: number): void {
    const track = this.tracks.get(id);
    if (!track) return;
    track.volume = Math.min(1, Math.max(0, volume));
    this.applyGain(track);
  }

  /**
   * Sets the gain that matches a track's loudness to the others (see
   * loudness.ts). The volume slider then works on top of it.
   */
  setLoudnessGain(id: string, gain: number): void {
    const track = this.tracks.get(id);
    if (!track) return;
    track.loudnessGain = gain;
    this.applyGain(track);
  }

  setMuted(id: string, muted: boolean): void {
    const track = this.tracks.get(id);
    if (!track) return;
    track.muted = muted;
    this.applyGain(track);
  }

  /**
   * Starts the mix. With a `leadIn` (seconds), bar 1 arrives that long after
   * the sound starts, and the loop's last bars play first as a count-in, like
   * a DAW's pre-roll. Recording from stopped uses this.
   */
  async play(leadIn = 0): Promise<void> {
    if (this.startedAt !== null) return;

    // Browsers keep audio paused until the user clicks something.
    // play() is called from a click, so resuming here is allowed.
    if (this.context.state === "suspended") await this.context.resume();

    const when = chooseStartTime(this.context.currentTime);
    this.startedAt = when + leadIn;
    this.soundStartedAt = when;
    for (const track of this.allTracks()) {
      this.startSource(track, when, wrapTime(when - this.startedAt, this.loopDuration));
    }
  }

  stop(): void {
    if (this.startedAt === null) return;
    for (const track of this.allTracks()) this.stopSource(track);
    this.startedAt = null;
    this.soundStartedAt = null;
  }

  private loopTrack(): Track {
    const track = this.tracks.get(LOOP_TRACK_ID);
    if (!track) throw new Error("Loop track is missing");
    return track;
  }

  /** The mix's tracks plus the click track, which isn't listed in getTracks(). */
  private allTracks(): Track[] {
    const tracks = [...this.tracks.values()];
    return this.clickTrack ? [...tracks, this.clickTrack] : tracks;
  }

  private addTrack(id: string, name: string, buffer: AudioBuffer): Track {
    const track = this.createTrack(id, name, buffer);
    this.tracks.set(id, track);
    return track;
  }

  private createTrack(id: string, name: string, buffer: AudioBuffer): Track {
    const gain = this.context.createGain();
    gain.connect(this.context.destination);
    return {
      id,
      name,
      buffer,
      playBuffer: buffer,
      fullAudio: null,
      audioStart: 0,
      gain,
      loudnessGain: 1,
      volume: 1,
      muted: false,
      offset: 0,
      trimStart: 0,
      trimEnd: buffer.duration,
      source: null,
      analyser: null,
      meterSamples: null,
    };
  }

  /**
   * Starts a track partway through the loop so it matches the other tracks.
   * If the track is already playing, its old sound stops at the exact moment
   * the new one starts.
   */
  private startInSync(track: Track, mixStartedAt: number): void {
    // During a lead-in, `when` is before mixStartedAt. wrapTime turns that
    // into a point near the end of the loop, matching the other tracks.
    const when = chooseStartTime(this.context.currentTime);
    const position = wrapTime(when - mixStartedAt, this.loopDuration);
    this.stopSource(track, when);
    this.startSource(track, when, position);
  }

  private startSource(track: Track, when: number, offset: number): void {
    const source = this.context.createBufferSource();
    source.buffer = track.playBuffer;
    source.loop = true;
    source.connect(track.gain);
    source.start(when, offset);
    track.source = source;
  }

  private clipCopy(buffer: AudioBuffer, trim: Trim, offset: number): AudioBuffer {
    const copy = this.context.createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate,
    );
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = renderClip(buffer.getChannelData(channel), buffer.sampleRate, trim, offset);
      copy.copyToChannel(samples, channel);
    }
    return copy;
  }

  /** Stops a track's sound now, or at the AudioContext time `when`. */
  private stopSource(track: Track, when?: number): void {
    const source = track.source;
    if (!source) return;
    track.source = null;
    if (when === undefined) {
      source.stop();
      source.disconnect();
    } else {
      source.stop(when);
      source.onended = () => source.disconnect();
    }
  }

  private applyGain(track: Track): void {
    const target = track.muted ? 0 : track.volume * track.loudnessGain;
    track.gain.gain.setTargetAtTime(target, this.context.currentTime, VOLUME_SMOOTHING_SECONDS);
  }
}
