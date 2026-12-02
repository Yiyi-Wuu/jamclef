// Tests the player's plumbing with a fake AudioContext, since tests run in
// Node, which has no real audio. Timing math is tested in timing.test.ts.
import { describe, expect, it, vi } from "vitest";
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
    gain: { value: 1, setTargetAtTime: vi.fn() },
  };
}

function makeFakeContext() {
  const sources: ReturnType<typeof makeFakeSource>[] = [];
  const gains: ReturnType<typeof makeFakeGain>[] = [];

  const context = {
    currentTime: 3,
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

  it("starts a moved layer from the matching point in its audio", async () => {
    const { sources, player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);
    player.setOffset("take-1", 1); // 1 s later

    await player.play();

    // At the mix start, a layer moved 1 s later is 1 s from its end.
    expect(sources[1]?.start).toHaveBeenCalledWith(player.startTime, 7);
  });

  it("keeps offsets inside the loop, so moving earlier wraps to the end", () => {
    const { player } = makePlayer();
    player.addLayer("take-1", "Take 1", layerBuffer);

    player.setOffset("take-1", -1);

    expect(player.getTracks()[1]?.offset).toBe(7);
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
    expect(position).toBeCloseTo(when - startedAt - 0.5);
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
});
