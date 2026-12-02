import { describe, expect, it } from "vitest";
import { computePeaks } from "./waveform";

describe("computePeaks", () => {
  it("keeps the loudest sample in each column, ignoring sign", () => {
    const samples = new Float32Array([0.1, -0.5, 0.2, 0.3, 0, -0.25]);
    const peaks = computePeaks([samples], 2);
    expect(peaks[0]).toBeCloseTo(0.5);
    expect(peaks[1]).toBeCloseTo(0.3);
  });

  it("uses the loudest channel", () => {
    const left = new Float32Array([0.1, 0.1]);
    const right = new Float32Array([0.5, 0.25]);
    expect(Array.from(computePeaks([left, right], 2))).toEqual([0.5, 0.25]);
  });

  it("returns silence for empty audio", () => {
    expect(Array.from(computePeaks([new Float32Array(0)], 3))).toEqual([0, 0, 0]);
  });

  it("caps values that go past full volume", () => {
    expect(Array.from(computePeaks([new Float32Array([1.5])], 1))).toEqual([1]);
  });
});
