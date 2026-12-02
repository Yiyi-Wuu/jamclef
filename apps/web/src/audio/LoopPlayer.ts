// Plays a loop and its layers together, in sync, on repeat (the "mix").
//
// How it works:
// - Each track (the loop, and every recorded layer) is an AudioBuffer of exactly
//   one loop length. An AudioBufferSourceNode with `loop = true` repeats it
//   sample-exactly, with no gap, because the audio hardware does the repeating.
// - All tracks start at the same AudioContext time, so they stay in sync.
// - Each track goes through its own GainNode, which sets its volume and mute.
// - A source node can only be started once, so every Play creates new ones.
// - When playback starts is decided by chooseStartTime() in timing.ts.
// - A layer can be moved earlier or later (its offset). Its sound then starts
//   from a different point in its buffer; the audio itself is never changed.
// - A layer can be trimmed. The player then plays a copy that is silent
//   outside the trim, and keeps the original so the trim can be changed.
import { layerPosition, wrapTime } from "./layerOffset";
import { chooseStartTime } from "./timing";
import { applyTrim, clampTrim, isTrimmed } from "./trim";

export const LOOP_TRACK_ID = "loop";

/** What the page needs to show a track's controls. */
export interface TrackInfo {
  id: string;
  name: string;
  volume: number;
  muted: boolean;
  /** How far the track has been moved later, in seconds, from 0 up to the loop length. */
  offset: number;
  /** The part of the track's own audio that is kept, in seconds. */
  trimStart: number;
  trimEnd: number;
  /** The recorded audio, untrimmed. */
  buffer: AudioBuffer;
}

interface Track extends TrackInfo {
  /** What actually plays: `buffer`, or a trimmed copy of it. */
  playBuffer: AudioBuffer;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
}

// How quickly volume changes take effect. A tiny fade avoids clicks.
const VOLUME_SMOOTHING_SECONDS = 0.01;

export class LoopPlayer {
  private readonly tracks = new Map<string, Track>();
  private startedAt: number | null = null;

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

  /** The audio-clock time playback started, or null when stopped. */
  get startTime(): number | null {
    return this.startedAt;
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

  getTracks(): TrackInfo[] {
    return [...this.tracks.values()].map(
      ({ id, name, volume, muted, offset, trimStart, trimEnd, buffer }) => ({
        id,
        name,
        volume,
        muted,
        offset,
        trimStart,
        trimEnd,
        buffer,
      }),
    );
  }

  /** Adds a recorded layer. If the mix is playing, the layer joins in sync. */
  addLayer(id: string, name: string, buffer: AudioBuffer): void {
    if (this.tracks.has(id)) throw new Error(`Track "${id}" already exists`);
    if (buffer.length !== this.loopFrames) {
      throw new Error(`Layer is ${buffer.length} samples, but the loop is ${this.loopFrames}`);
    }
    const track = this.addTrack(id, name, buffer);
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
  }

  /**
   * Moves a layer later by `offset` seconds (negative moves it earlier).
   * While playing, the layer switches to its new position at the next
   * scheduled moment, so there is no gap or overlap in the sound.
   */
  setOffset(id: string, offset: number): void {
    const track = this.tracks.get(id);
    if (!track || id === LOOP_TRACK_ID) return;
    track.offset = wrapTime(offset, this.loopDuration);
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
    track.playBuffer = isTrimmed(trim, this.loopDuration)
      ? this.trimmedCopy(track.buffer, trim.start, trim.end)
      : track.buffer;
    if (this.startedAt !== null) this.startInSync(track, this.startedAt);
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

  setMuted(id: string, muted: boolean): void {
    const track = this.tracks.get(id);
    if (!track) return;
    track.muted = muted;
    this.applyGain(track);
  }

  async play(): Promise<void> {
    if (this.startedAt !== null) return;

    // Browsers keep audio paused until the user clicks something.
    // play() is called from a click, so resuming here is allowed.
    if (this.context.state === "suspended") await this.context.resume();

    const when = chooseStartTime(this.context.currentTime);
    for (const track of this.tracks.values()) {
      this.startSource(track, when, layerPosition(0, track.offset, this.loopDuration));
    }
    this.startedAt = when;
  }

  stop(): void {
    if (this.startedAt === null) return;
    for (const track of this.tracks.values()) this.stopSource(track);
    this.startedAt = null;
  }

  private loopTrack(): Track {
    const track = this.tracks.get(LOOP_TRACK_ID);
    if (!track) throw new Error("Loop track is missing");
    return track;
  }

  private addTrack(id: string, name: string, buffer: AudioBuffer): Track {
    const gain = this.context.createGain();
    gain.connect(this.context.destination);
    const track: Track = {
      id,
      name,
      buffer,
      playBuffer: buffer,
      gain,
      volume: 1,
      muted: false,
      offset: 0,
      trimStart: 0,
      trimEnd: buffer.duration,
      source: null,
    };
    this.tracks.set(id, track);
    return track;
  }

  /**
   * Starts a track partway through the loop so it matches the other tracks.
   * If the track is already playing, its old sound stops at the exact moment
   * the new one starts.
   */
  private startInSync(track: Track, mixStartedAt: number): void {
    const when = Math.max(chooseStartTime(this.context.currentTime), mixStartedAt);
    const position = layerPosition(when - mixStartedAt, track.offset, this.loopDuration);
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

  private trimmedCopy(buffer: AudioBuffer, start: number, end: number): AudioBuffer {
    const copy = this.context.createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate,
    );
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = applyTrim(buffer.getChannelData(channel), buffer.sampleRate, { start, end });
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
    const target = track.muted ? 0 : track.volume;
    track.gain.gain.setTargetAtTime(target, this.context.currentTime, VOLUME_SMOOTHING_SECONDS);
  }
}
