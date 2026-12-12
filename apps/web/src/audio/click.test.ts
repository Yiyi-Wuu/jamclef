import { describe, expect, it } from "vitest";
import { makeClickSamples } from "./click";

// 8000 samples per second, high enough to hold the 1500 Hz accent click.
// 120 BPM: a beat is 4000 samples. 2/4, 2 bars: 4 beats, 16000 samples.
const RATE = 8000;
const BEAT = 4000;
const timing = { bpm: 120, beatsPerBar: 2, beatUnit: 4 as const, bars: 2 };

function loudAt(samples: Float32Array, from: number, to: number): boolean {
  return samples.subarray(from, to).some((value) => Math.abs(value) > 0.01);
}

describe("makeClickSamples", () => {
  const samples = makeClickSamples(RATE, 4 * BEAT, timing);

  it("is exactly one loop long", () => {
    expect(samples).toHaveLength(4 * BEAT);
  });

  it("clicks at the start of every beat", () => {
    for (const beat of [0, 1, 2, 3]) {
      expect(loudAt(samples, beat * BEAT, beat * BEAT + 100)).toBe(true);
    }
  });

  it("is silent between clicks", () => {
    expect(loudAt(samples, 1000, BEAT)).toBe(false);
  });

  it("stops at the loop's end instead of running past it", () => {
    expect(makeClickSamples(RATE, 3 * BEAT + 10, timing)).toHaveLength(3 * BEAT + 10);
  });
});
