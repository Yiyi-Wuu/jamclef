import { describe, expect, it } from "vitest";
import { seededRandom } from "./beatGenerator";
import {
  combineClickDelays,
  findClickDelay,
  MAX_SPREAD_SECONDS,
  MIN_GOOD_CLICKS,
  MIN_MATCH_STRENGTH,
} from "./calibration";
import { makeChirp } from "./calibrationSignal";

const RATE = 48000;
const CHIRP = makeChirp(RATE);
const MAX_DELAY = Math.round(0.3 * RATE);

/** Quiet random hiss, the same every run. */
function noise(length: number, volume: number, seed = 1): Float32Array {
  const random = seededRandom(seed);
  return Float32Array.from({ length }, () => (random() * 2 - 1) * volume);
}

/** Adds `sound × gain` into `into` starting at `at`. */
function mixIn(into: Float32Array, sound: Float32Array, at: number, gain: number) {
  for (let i = 0; i < sound.length && at + i < into.length; i++) {
    into[at + i] = (into[at + i] ?? 0) + (sound[i] ?? 0) * gain;
  }
}

describe("findClickDelay", () => {
  it("finds a clean copy of the chirp at the exact delay", () => {
    const recording = new Float32Array(RATE);
    mixIn(recording, CHIRP, 1000 + 2345, 1);
    const match = findClickDelay(recording, CHIRP, 1000, MAX_DELAY);
    expect(match.delaySamples).toBe(2345);
    expect(match.strength).toBeGreaterThan(0.99);
  });

  it("finds a delay of zero", () => {
    const recording = new Float32Array(RATE);
    mixIn(recording, CHIRP, 500, 1);
    expect(findClickDelay(recording, CHIRP, 500, MAX_DELAY).delaySamples).toBe(0);
  });

  it("finds a quiet chirp in background noise", () => {
    const recording = noise(RATE, 0.05);
    mixIn(recording, CHIRP, 2000 + 4321, 0.2);
    const match = findClickDelay(recording, CHIRP, 2000, MAX_DELAY);
    expect(match.delaySamples).toBe(4321);
    expect(match.strength).toBeGreaterThan(MIN_MATCH_STRENGTH);
  });

  it("picks the chirp, not a weaker echo after it", () => {
    const recording = noise(RATE, 0.05);
    mixIn(recording, CHIRP, 1000 + 3000, 0.5);
    mixIn(recording, CHIRP, 1000 + 3000 + 900, 0.2);
    expect(findClickDelay(recording, CHIRP, 1000, MAX_DELAY).delaySamples).toBe(3000);
  });

  it("finds a chirp recorded upside down", () => {
    // Some microphones and audio interfaces flip the wave over.
    const recording = new Float32Array(RATE);
    mixIn(recording, CHIRP, 1000 + 1234, -0.6);
    const match = findClickDelay(recording, CHIRP, 1000, MAX_DELAY);
    expect(match.delaySamples).toBe(1234);
    expect(match.strength).toBeGreaterThan(0.99);
  });

  it("reports a weak match when there is no chirp", () => {
    const match = findClickDelay(noise(RATE, 0.1, 7), CHIRP, 1000, MAX_DELAY);
    expect(match.strength).toBeLessThan(MIN_MATCH_STRENGTH);
  });

  it("doesn't read past the end of the recording", () => {
    const recording = new Float32Array(3000);
    mixIn(recording, CHIRP, 2000, 1);
    const match = findClickDelay(recording, CHIRP, 1500, MAX_DELAY);
    expect(match.delaySamples).toBe(500);
  });
});

describe("combineClickDelays", () => {
  it("uses the median delay", () => {
    const result = combineClickDelays([0.101, 0.1, 0.1, 0.099, 0.1, 0.1]);
    expect(result).toEqual({ ok: true, latencySeconds: 0.1, spreadSeconds: 0 });
  });

  it("isn't pulled off by one bad measurement", () => {
    const result = combineClickDelays([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.28]);
    expect(result.ok && result.latencySeconds).toBe(0.1);
  });

  it("averages the middle two when there's an even number", () => {
    const result = combineClickDelays([0.1, 0.1, 0.1, 0.102, 0.102, 0.102]);
    expect(result.ok && result.latencySeconds).toBeCloseTo(0.101, 9);
  });

  it("reports the spread as the median distance from the median", () => {
    // Distances from 0.1: 0, 0.001, 0.001, 0.001, 0 → median 0.001.
    const result = combineClickDelays([0.1, 0.099, 0.101, 0.101, 0.1]);
    expect(result.ok && result.spreadSeconds).toBeCloseTo(0.001, 9);
  });

  it(`needs at least ${MIN_GOOD_CLICKS} delays`, () => {
    const delays = Array.from({ length: MIN_GOOD_CLICKS - 1 }, () => 0.1);
    expect(combineClickDelays(delays)).toEqual({ ok: false, reason: "too-few-clicks" });
    expect(combineClickDelays([])).toEqual({ ok: false, reason: "too-few-clicks" });
  });

  it("refuses delays that disagree too much", () => {
    const step = MAX_SPREAD_SECONDS * 3;
    const delays = [0.1, 0.1 + step, 0.1 - step, 0.1 + 2 * step, 0.1 - 2 * step, 0.1 + step];
    expect(combineClickDelays(delays)).toEqual({ ok: false, reason: "inconsistent" });
  });

  it("doesn't change the array it's given", () => {
    const delays = [0.3, 0.1, 0.2, 0.1, 0.1];
    combineClickDelays(delays);
    expect(delays).toEqual([0.3, 0.1, 0.2, 0.1, 0.1]);
  });
});
