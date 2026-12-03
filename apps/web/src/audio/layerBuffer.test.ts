import { describe, expect, it } from "vitest";
import { cutLoop, rotateLater } from "./layerBuffer";

const take = Float32Array.from([1, 2, 3, 4, 5, 6]);

describe("cutLoop", () => {
  it("copies a slice from the middle", () => {
    expect(Array.from(cutLoop(take, 2, 3))).toEqual([3, 4, 5]);
  });

  it("pads with silence when the slice runs past the end", () => {
    expect(Array.from(cutLoop(take, 4, 4))).toEqual([5, 6, 0, 0]);
  });

  it("pads with silence when the slice starts before the recording", () => {
    expect(Array.from(cutLoop(take, -2, 4))).toEqual([0, 0, 1, 2]);
  });

  it("returns silence when the slice misses the recording entirely", () => {
    expect(Array.from(cutLoop(take, 10, 2))).toEqual([0, 0]);
  });

  it("always returns exactly the requested length", () => {
    expect(cutLoop(take, 0, 100)).toHaveLength(100);
  });
});

describe("rotateLater", () => {
  const loop = Float32Array.from([1, 2, 3, 4]);

  it("moves samples later and wraps the end round to the start", () => {
    expect(Array.from(rotateLater(loop, 1))).toEqual([4, 1, 2, 3]);
  });

  it("leaves the samples alone for a shift of 0 or a whole loop", () => {
    expect(Array.from(rotateLater(loop, 0))).toEqual([1, 2, 3, 4]);
    expect(Array.from(rotateLater(loop, 4))).toEqual([1, 2, 3, 4]);
  });

  it("puts a take that began halfway through the loop in the right place", () => {
    // The take's first half belongs in the loop's second half.
    expect(Array.from(rotateLater(loop, 2))).toEqual([3, 4, 1, 2]);
  });

  it("handles empty audio", () => {
    expect(rotateLater(new Float32Array(0), 3)).toHaveLength(0);
  });
});
