import { describe, expect, it } from "vitest";
import { findTakeStartSample } from "./alignment";
import type { RecordedTake } from "./TakeRecorder";

// A take that started at 16.0 s on the audio clock, at 48 kHz.
function makeTake(overrides: Partial<RecordedTake> = {}): RecordedTake {
  return {
    samples: new Float32Array(0),
    sampleRate: 48000,
    firstSampleTime: 16,
    baseLatency: null,
    outputLatency: null,
    inputLatency: null,
    ...overrides,
  };
}

describe("findTakeStartSample", () => {
  it("finds bar 1 from the time difference when no latency is reported", () => {
    // Bar 1 is 2 s in: 2 × 48000.
    expect(findTakeStartSample(makeTake(), 18)).toBe(96000);
  });

  it("moves later by all three latencies added together", () => {
    const take = makeTake({ baseLatency: 0.01, outputLatency: 0.02, inputLatency: 0.01 });
    // 2.04 s × 48000.
    expect(findTakeStartSample(take, 18)).toBe(97920);
  });

  it("still counts the other latencies when only some are reported", () => {
    const take = makeTake({ baseLatency: 0.01, outputLatency: 0.02 });
    // 2.03 s × 48000.
    expect(findTakeStartSample(take, 18)).toBe(97440);
  });

  it("returns a whole number of samples", () => {
    const take = makeTake({ sampleRate: 44100, outputLatency: 0.0123 });
    expect(Number.isInteger(findTakeStartSample(take, 18))).toBe(true);
  });

  it("goes negative when bar 1 came before the recording started", () => {
    expect(findTakeStartSample(makeTake(), 15.5)).toBe(-24000);
  });

  it("uses a measured latency instead of the reported ones", () => {
    const take = makeTake({ baseLatency: 0.01, outputLatency: 0.02, inputLatency: 0.01 });
    // 2.1 s × 48000.
    expect(findTakeStartSample(take, 18, 0.1)).toBe(100800);
  });

  it("uses a measured latency of zero rather than falling back", () => {
    const take = makeTake({ outputLatency: 0.02 });
    expect(findTakeStartSample(take, 18, 0)).toBe(96000);
  });
});
