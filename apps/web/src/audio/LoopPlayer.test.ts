// Tests the player's plumbing with a fake AudioContext, since tests run in
// Node, which has no real audio. Timing logic is tested in timing.test.ts.
import { describe, expect, it, vi } from "vitest";
import { LoopPlayer } from "./LoopPlayer";

function makeFakeContext() {
  const sources: Array<{
    buffer: unknown;
    loop: boolean;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const context = {
    currentTime: 3,
    state: "suspended" as AudioContextState,
    destination: {},
    resume: vi.fn(async () => {
      context.state = "running";
    }),
    createBufferSource: vi.fn(() => {
      const source = {
        buffer: null as unknown,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source;
    }),
  };

  return { context, sources };
}

const fakeBuffer = {} as AudioBuffer;

describe("LoopPlayer", () => {
  it("resumes the audio context and starts a looping source", async () => {
    const { context, sources } = makeFakeContext();
    const player = new LoopPlayer(context as unknown as AudioContext, fakeBuffer);

    await player.play();

    expect(context.resume).toHaveBeenCalled();
    expect(sources).toHaveLength(1);
    expect(sources[0]?.buffer).toBe(fakeBuffer);
    expect(sources[0]?.loop).toBe(true);
    expect(sources[0]?.start).toHaveBeenCalledWith(player.startTime);
    expect(player.isPlaying).toBe(true);
  });

  it("ignores a second play while already playing", async () => {
    const { context, sources } = makeFakeContext();
    const player = new LoopPlayer(context as unknown as AudioContext, fakeBuffer);

    await player.play();
    await player.play();

    expect(sources).toHaveLength(1);
  });

  it("stops the source and can play again with a new one", async () => {
    const { context, sources } = makeFakeContext();
    const player = new LoopPlayer(context as unknown as AudioContext, fakeBuffer);

    await player.play();
    player.stop();

    expect(sources[0]?.stop).toHaveBeenCalled();
    expect(player.isPlaying).toBe(false);
    expect(player.startTime).toBeNull();

    await player.play();
    expect(sources).toHaveLength(2);
  });
});
