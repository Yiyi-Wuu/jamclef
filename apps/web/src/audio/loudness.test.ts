import { describe, expect, it } from "vitest";
import { loudnessGain, MAX_BOOST_DB, MAX_CUT_DB, TARGET_LUFS } from "./loudness";

const db = (gain: number) => 20 * Math.log10(gain);

describe("loudnessGain", () => {
  it("leaves a track at the target alone", () => {
    expect(loudnessGain(TARGET_LUFS)).toBeCloseTo(1, 9);
  });

  it("turns a louder track down by the difference", () => {
    expect(db(loudnessGain(TARGET_LUFS + 8))).toBeCloseTo(-8, 9);
  });

  it("turns a quieter track up by the difference", () => {
    expect(db(loudnessGain(TARGET_LUFS - 4))).toBeCloseTo(4, 9);
  });

  it("limits how far it turns tracks up and down", () => {
    expect(db(loudnessGain(-60))).toBeCloseTo(MAX_BOOST_DB, 9);
    expect(db(loudnessGain(5))).toBeCloseTo(-MAX_CUT_DB, 9);
  });

  it("leaves unmeasured and silent tracks alone", () => {
    expect(loudnessGain(null)).toBe(1);
    expect(loudnessGain(undefined)).toBe(1);
    expect(loudnessGain(-Infinity)).toBe(1);
  });
});
