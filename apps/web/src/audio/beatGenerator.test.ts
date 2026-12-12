import { describe, expect, it } from "vitest";
import { generateBeat, randomPattern, seededRandom } from "./beatGenerator";

const TIMING = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };
const RATE = 8000;

describe("generateBeat", () => {
  it("is exactly one loop long", () => {
    // 120 BPM, 4 bars of 4: 8 seconds.
    expect(generateBeat(TIMING, RATE, 1)).toHaveLength(8 * RATE);
    expect(
      generateBeat({ bpm: 90, beatsPerBar: 3, beatUnit: 4 as const, bars: 2 }, RATE, 1),
    ).toHaveLength(4 * RATE);
  });

  it("makes the same beat from the same seed, and a different one from another", () => {
    const a = generateBeat(TIMING, RATE, 7);
    expect(generateBeat(TIMING, RATE, 7)).toEqual(a);
    expect(generateBeat(TIMING, RATE, 8)).not.toEqual(a);
  });

  it("peaks at 80% of full volume", () => {
    const beat = generateBeat(TIMING, RATE, 3);
    const peak = beat.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
    expect(peak).toBeCloseTo(0.8, 5);
  });
});

describe("randomPattern", () => {
  it("always starts the bar with a kick and puts the snare on beats 2 and 4", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { kick, snare } = randomPattern(4, seededRandom(seed));
      expect(kick[0]).toBe(true);
      expect(snare.flatMap((hit, step) => (hit ? [step] : []))).toEqual([4, 12]);
    }
  });
});
