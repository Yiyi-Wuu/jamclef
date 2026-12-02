import { describe, expect, it } from "vitest";
import { cutLoop } from "./layerBuffer";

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
