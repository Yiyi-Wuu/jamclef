import { describe, expect, it } from "vitest";
import { fitToLength, loopFramesFor, silentLoop } from "./newLoop";

describe("loopFramesFor", () => {
  it("counts the samples in one loop", () => {
    expect(loopFramesFor({ bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 }, 48000)).toBe(
      384000,
    );
  });
});

describe("silentLoop", () => {
  it("is one loop of silence", () => {
    const loop = silentLoop({ bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 1 }, 1000);
    expect(loop).toHaveLength(2000);
    expect(loop.every((sample) => sample === 0)).toBe(true);
  });
});

describe("fitToLength", () => {
  it("cuts audio that's too long", () => {
    const [channel] = fitToLength([new Float32Array([1, 2, 3, 4])], 2);
    expect(Array.from(channel ?? [])).toEqual([1, 2]);
  });

  it("pads audio that's too short with silence", () => {
    const [left, right] = fitToLength([new Float32Array([1]), new Float32Array([2])], 3);
    expect(Array.from(left ?? [])).toEqual([1, 0, 0]);
    expect(Array.from(right ?? [])).toEqual([2, 0, 0]);
  });
});
