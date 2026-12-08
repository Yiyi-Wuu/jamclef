import { describe, expect, it } from "vitest";
import { seededRandom } from "./beatGenerator";
import { chirpOffsets, makeChirp } from "./calibrationSignal";
import { measureTake } from "./runCalibration";
import type { RecordedTake } from "./TakeRecorder";

const RATE = 48000;

/** A take that heard every chirp `latency` seconds late, except the ones in `missed`. */
function fakeTake(
  latency: number,
  missed: number[] = [],
): { take: RecordedTake; playedAt: number } {
  const firstSampleTime = 10;
  const playedAt = 10.3;
  const random = seededRandom(3);
  const samples = Float32Array.from({ length: RATE * 6 }, () => (random() * 2 - 1) * 0.02);
  const chirp = makeChirp(RATE);
  chirpOffsets().forEach((offset, index) => {
    if (missed.includes(index)) return;
    const at = Math.round((playedAt + offset + latency - firstSampleTime) * RATE);
    chirp.forEach((value, i) => (samples[at + i] = (samples[at + i] ?? 0) + value * 0.3));
  });
  const take: RecordedTake = {
    samples,
    sampleRate: RATE,
    firstSampleTime,
    baseLatency: null,
    outputLatency: null,
    inputLatency: null,
  };
  return { take, playedAt };
}

describe("measureTake", () => {
  it("measures the round-trip latency from every chirp", () => {
    const { take, playedAt } = fakeTake(0.037);
    const run = measureTake(take, playedAt);
    expect(run.clicksFound).toBe(run.clicksPlayed);
    expect(run.result.ok && run.result.latencySeconds).toBeCloseTo(0.037, 4);
  });

  it("skips chirps the microphone didn't hear", () => {
    const { take, playedAt } = fakeTake(0.12, [2, 5]);
    const run = measureTake(take, playedAt);
    expect(run.clicksFound).toBe(run.clicksPlayed - 2);
    expect(run.result.ok && run.result.latencySeconds).toBeCloseTo(0.12, 4);
  });

  it("fails when almost nothing was heard", () => {
    const { take, playedAt } = fakeTake(0.05, [0, 1, 2, 3, 4, 5]);
    expect(measureTake(take, playedAt).result).toEqual({ ok: false, reason: "too-few-clicks" });
  });
});
