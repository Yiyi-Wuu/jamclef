// Tests the player's plumbing with a fake AudioContext, since tests run in
// Node, which has no real audio. Timing math is tested in timing.test.ts.
import { describe, expect, it, vi } from "vitest";
import { meterLevel } from "./meter";
import { LOOP_TRACK_ID, LoopPlayer } from "./LoopPlayer";

function makeFakeSource() {
  return {
    buffer: null as unknown,
    loop: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

function makeFakeGain() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      value: 1,
      setTargetAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    },
  };
}

function makeFakeContext() {
  const sources: ReturnType<typeof makeFakeSource>[] = [];
  const gains: ReturnType<typeof makeFakeGain>[] = [];

  const context = {
    currentTime: 3,
    sampleRate: 48000,
    state: "suspended" as AudioContextState,
    destination: {},
    resume: vi.fn(async () => {
      context.state = "running";
    }),
    createBufferSource: vi.fn(() => {
      const source = makeFakeSource();
      sources.push(source);
      return source;
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      copyToChannel: vi.fn(),
    })),
    createGain: vi.fn(() => {
      const gain = makeFakeGain();
      gains.push(gain);
      return gain;
    }),
    // Every reading is a steady signal at a quarter of full scale.
    createAnalyser: vi.fn(() => ({
      fftSize: 2048,
      getFloatTimeDomainData: vi.fn((samples: Float32Array) => samples.fill(0.25)),
    })),
  };

  return { context, sources, gains };
}

// An 8-second loop at 48 kHz.
const loopBuffer = { duration: 8, length: 384000 } as AudioBuffer;
const layerBuffer = {
  duration: 8,
  length: 384000,
  sampleRate: 48000,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(384000),
} as unknown as AudioBuffer;

function makePlayer() {
  const fake = makeFakeContext();
  const player = new LoopPlayer(fake.context as unknown as AudioContext, loopBuffer, "Beat");
  return { ...fake, player };
}

describe("LoopPlayer", () => {
  it("resumes the audio context and starts a looping source", async () => {
    const { context, sources, player } = makePlayer();

    await player.play();

    expect(context.resume).toHaveBeenCalled();
    expect(sources).toHaveLength(1);
    expect(sources[0]?.buffer).toBe(loopBuffer);
    expect(sources[0]?.loop).toBe(true);
    expect(sources[0]?.start).toHaveBeenCalledWith(player.startTime, 0);
    expect(player.isPlaying).toBe(true);
  });

  it("ignores a second play while already playing", async () => {
    const { sources, player } = makePlayer();

    await player.play();
    await player.play();

    expect(sources).toHaveLength(1);
  });

  it("stops the source and can play again with a new one", async () => {
    const { sources, player } = makePlayer();

    await player.play();
    player.stop();

    expect(sources[0]?.stop).toHaveBeenCalled();
    expect(player.isPlaying).toBe(false);
    expect(player.startTime).toBeNull();

    await player.play();
    expect(sources).toHaveLength(2);
  });

  it("starts every track at the same time", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    await player.play();

    expect(sources).toHaveLength(2);
    expect(sources[0]?.start).toHaveBeenCalledWith(player.startTime, 0);
    expect(sources[1]?.start).toHaveBeenCalledWith(player.startTime, 0);
  });

  it("starts a layer added during playback partway through the loop", async () => {
    const { context, sources, player } = makePlayer();
    await player.play();
    const startedAt = player.startTime ?? 0;

    context.currentTime = startedAt + 10; // 10 s in = 2 s into the second loop
    player.addLayer("take-1", "Take 1", layerBuffer);

    const [when, offset] = sources[1]?.start.mock.calls[0] ?? [];
    expect(when).toBeGreaterThanOrEqual(context.currentTime);
    expect(offset).toBeCloseTo((when - startedAt) % 8);
  });

  it("puts a deleted layer back in its old place with its settings", () => {
    const { player } = makePlayer();
    player.addLayer("a", "Bass", layerBuffer);
    player.addLayer("b", "Keys", layerBuffer);
    player.setVolume("a", 0.4);
    player.setMuted("a", true);
    const before = player.snapshot();

    player.removeLayer("a");
    player.rename("b", "Piano");
    player.addLayer("c", "Take 3", layerBuffer);
    player.restore(before);

    expect(player.getTracks().map((track) => [track.id, track.name])).toEqual([
      [LOOP_TRACK_ID, "Beat"],
      ["a", "Bass"],
      ["b", "Keys"],
    ]);
    expect(player.getTracks()[1]).toMatchObject({ volume: 0.4, muted: true });
  });

  it("reads a track's level through a listening branch, made once", () => {
    const { player, context, gains } = makePlayer();
    const first = player.level(LOOP_TRACK_ID);
    player.level(LOOP_TRACK_ID);

    expect(first).toBeCloseTo(meterLevel(new Float32Array(1).fill(0.25)));
    expect(context.createAnalyser).toHaveBeenCalledTimes(1);
    // The analyser hangs off the track's gain; nothing else is rewired.
    expect(gains[0]?.connect).toHaveBeenCalledTimes(2);
    expect(player.level("no-such-track")).toBe(0);
  });

  it("rejects a layer that isn't exactly one loop long", () => {
    const { player } = makePlayer();
    const short = { duration: 4, length: 192000 } as AudioBuffer;

    expect(() => player.addLayer("take-1", "Take 1", short)).toThrow();
  });

  it("lists the loop first, then layers in the order they were added", () => {
    const { player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    expect(player.getTracks().map((t) => t.id)).toEqual([LOOP_TRACK_ID, "take-1"]);
  });

  it("mutes by setting the track's volume to 0, and unmutes back to its volume", () => {
    const { gains, player } = makePlayer();
    const loopGain = gains[0]?.gain.setTargetAtTime;

    player.setVolume(LOOP_TRACK_ID, 0.5);
    player.setMuted(LOOP_TRACK_ID, true);
    player.setMuted(LOOP_TRACK_ID, false);

    expect(loopGain?.mock.calls.map((call) => call[0])).toEqual([0.5, 0, 0.5]);
  });

  it("multiplies the volume by the loudness-matching gain", () => {
    const { gains, player } = makePlayer();
    const loopGain = gains[0]?.gain.setTargetAtTime;

    player.setLoudnessGain(LOOP_TRACK_ID, 0.5);
    player.setVolume(LOOP_TRACK_ID, 0.8);
    player.setMuted(LOOP_TRACK_ID, true);

    expect(loopGain?.mock.calls.map((call) => call[0])).toEqual([0.5, 0.4, 0]);
    expect(player.getTracks()[0]?.volume).toBe(0.8);
  });

  it("keeps volume between 0 and 1", () => {
    const { player } = makePlayer();

    player.setVolume(LOOP_TRACK_ID, 3);

    expect(player.getTracks()[0]?.volume).toBe(1);
  });

  it("removes a layer and stops its sound", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);
    await player.play();

    player.removeLayer("take-1");

    expect(sources[1]?.stop).toHaveBeenCalled();
    expect(player.getTracks()).toHaveLength(1);
  });

  it("never removes the loop itself", () => {
    const { player } = makePlayer();

    player.removeLayer(LOOP_TRACK_ID);

    expect(player.getTracks()).toHaveLength(1);
  });

  it("plays a moved layer from a copy with the move built in", async () => {
    const { context, sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);
    player.setOffset("take-1", 1); // 1 s later

    await player.play();

    expect(context.createBuffer).toHaveBeenCalledWith(1, 384000, 48000);
    expect(sources[1]?.buffer).not.toBe(layerBuffer);
    // Every track starts from the loop's start; the move is in the copy.
    expect(sources[1]?.start).toHaveBeenCalledWith(player.startTime, 0);
  });

  it("keeps offsets inside the loop, so moving earlier rotates to the end", () => {
    const { player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setOffset("take-1", -1);

    expect(player.getTracks()[1]?.offset).toBe(7);
  });

  it("goes back to the original audio when the move is undone", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setOffset("take-1", 1);
    player.setOffset("take-1", 0);
    await player.play();

    expect(sources[1]?.buffer).toBe(layerBuffer);
  });

  it("switches a playing layer to its new position with no gap", async () => {
    const { context, sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);
    await player.play();
    const startedAt = player.startTime ?? 0;

    context.currentTime = startedAt + 3;
    player.setOffset("take-1", 0.5);

    const [when, position] = sources[2]?.start.mock.calls[0] ?? [];
    expect(sources[1]?.stop).toHaveBeenCalledWith(when);
    expect(position).toBeCloseTo(when - startedAt);
  });

  it("never moves the loop itself", () => {
    const { player } = makePlayer();

    player.setOffset(LOOP_TRACK_ID, 1);

    expect(player.getTracks()[0]?.offset).toBe(0);
  });

  it("plays a trimmed copy and keeps the original", async () => {
    const { context, sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setTrim("take-1", 1, 3);
    await player.play();

    expect(context.createBuffer).toHaveBeenCalledWith(1, 384000, 48000);
    expect(sources[1]?.buffer).not.toBe(layerBuffer);
    expect(player.getTracks()[1]).toMatchObject({ trimStart: 1, trimEnd: 3, buffer: layerBuffer });
  });

  it("goes back to the original when the trim is undone", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setTrim("take-1", 1, 3);
    player.setTrim("take-1", 0, 8);
    await player.play();

    expect(sources[1]?.buffer).toBe(layerBuffer);
  });

  it("switches a playing layer to its trimmed sound with no gap", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);
    await player.play();

    player.setTrim("take-1", 1, 3);

    const [when] = sources[2]?.start.mock.calls[0] ?? [];
    expect(sources[1]?.stop).toHaveBeenCalledWith(when);
  });

  it("plays the loop's end first when started with a lead-in", async () => {
    const { sources, player } = makePlayer();

    await player.play(2); // a 2-second count-in

    const [when, position] = sources[0]?.start.mock.calls[0] ?? [];
    expect(player.soundStartTime).toBe(when);
    expect(player.startTime).toBe(when + 2);
    expect(position).toBeCloseTo(6); // the last 2 s of the 8 s loop
  });

  it("plays the click track with the mix but doesn't list it as a track", async () => {
    const { sources, player } = makePlayer();
    player.setClickBuffer(layerBuffer);

    await player.play();

    expect(sources.map((source) => source.buffer)).toEqual([loopBuffer, layerBuffer]);
    expect(player.getTracks()).toHaveLength(1);
  });

  it("keeps the click silent until the metronome is turned on", () => {
    const { gains, player } = makePlayer();
    player.setClickBuffer(layerBuffer);
    const click = gains[1]?.gain;
    expect(click?.value).toBe(0);

    player.setMetronome(true);

    expect(click?.setTargetAtTime.mock.calls[0]?.[0]).toBe(1);
  });

  it("clicks for a count-in, then goes quiet at the given time", () => {
    const { gains, player } = makePlayer();
    player.setClickBuffer(layerBuffer);

    player.clickUntil(12);

    const click = gains[1]?.gain;
    expect(click?.setValueAtTime.mock.calls).toEqual([
      [1, 3],
      [0, 12],
    ]);
  });

  it("doesn't schedule count-in clicks when the metronome is already on", () => {
    const { gains, player } = makePlayer();
    player.setClickBuffer(layerBuffer);
    player.setMetronome(true);

    player.clickUntil(12);

    expect(gains[1]?.gain.setValueAtTime).not.toHaveBeenCalled();
  });

  it("slides an upload's audio to play a later part of the file", () => {
    const { context, player } = makePlayer();
    const file = new Float32Array(384000 * 3).fill(0.5); // 24 s of audio
    player.addLayer("upload-1", "Song", layerBuffer, file);

    player.setAudioStart("upload-1", 4);

    const track = player.getTracks()[1];
    expect(track?.audioStart).toBe(4);
    expect(track?.buffer).not.toBe(layerBuffer);
    expect(context.createBuffer).toHaveBeenLastCalledWith(1, 384000, 48000);
  });

  it("starts the song partway into the loop, with silence before it", () => {
    const { context, player } = makePlayer();
    const file = new Float32Array(384000 * 3).fill(0.5); // 24 s of audio
    player.addLayer("upload-1", "Song", layerBuffer, file);

    player.setAudioStart("upload-1", -2);

    expect(player.getTracks()[1]?.audioStart).toBe(-2);
    const buffer = context.createBuffer.mock.results.at(-1)?.value;
    const samples = buffer.copyToChannel.mock.calls[0][0] as Float32Array;
    expect(samples[96000 - 1]).toBe(0); // just before 2 s: silence
    expect(samples[96000]).toBe(0.5); // from 2 s: the song
    expect(samples[384000 - 1]).toBe(0.5);
  });

  it("plays silence after the song ends", () => {
    const { context, player } = makePlayer();
    const file = new Float32Array(384000 * 3).fill(0.5); // 24 s of audio
    player.addLayer("upload-1", "Song", layerBuffer, file);

    player.setAudioStart("upload-1", 20);

    expect(player.getTracks()[1]?.audioStart).toBe(20);
    const buffer = context.createBuffer.mock.results.at(-1)?.value;
    const samples = buffer.copyToChannel.mock.calls[0][0] as Float32Array;
    expect(samples[192000 - 1]).toBe(0.5); // the song's last 4 s
    expect(samples[192000]).toBe(0); // then silence
  });

  it("keeps some of the song in the loop, however far it's slid", () => {
    const { player } = makePlayer();
    const file = new Float32Array(384000 * 3); // 24 s
    player.addLayer("upload-1", "Song", layerBuffer, file);

    player.setAudioStart("upload-1", 30);
    expect(player.getTracks()[1]?.audioStart).toBeCloseTo(23.95);

    player.setAudioStart("upload-1", -10);
    expect(player.getTracks()[1]?.audioStart).toBeCloseTo(-7.95);
  });

  it("doesn't rotate an upload, which slides instead", () => {
    const { player } = makePlayer();
    player.addLayer("upload-1", "Song", layerBuffer, new Float32Array(384000 * 3));

    player.setOffset("upload-1", 1);

    expect(player.getTracks()[1]?.offset).toBe(0);
  });

  it("can't slide a recorded take, which has no extra audio", () => {
    const { player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setAudioStart("take-1", 2);

    expect(player.getTracks()[1]?.audioStart).toBe(0);
  });
});
