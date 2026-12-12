import { describe, expect, it } from "vitest";
import { METER_FLOOR_DB, meterLevel } from "./meter";

describe("meterLevel", () => {
  it("reads 0 for silence and nothing", () => {
    expect(meterLevel(new Float32Array(128))).toBe(0);
    expect(meterLevel(new Float32Array(0))).toBe(0);
  });

  it("reads 1 at full scale", () => {
    expect(meterLevel(new Float32Array(128).fill(1))).toBe(1);
  });

  it("spreads decibels evenly, so half way is half the floor", () => {
    const amplitude = 10 ** (METER_FLOOR_DB / 2 / 20);
    expect(meterLevel(new Float32Array(128).fill(amplitude))).toBeCloseTo(0.5);
  });

  it("reads 0 below the floor", () => {
    expect(meterLevel(new Float32Array(128).fill(1e-4))).toBe(0);
  });
});
