import { describe, expect, it } from "vitest";
import { getRecordProgress } from "./recordProgress";

// 120 BPM, 4/4, 4 bars: a beat is 0.5 s, a bar is 2 s, the loop is 8 s.
const timing = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };
const LOOP = 8;
const TARGET = 10;

describe("getRecordProgress", () => {
  it("counts down whole beats before bar 1", () => {
    expect(getRecordProgress(TARGET - 1.5, TARGET, LOOP, timing)).toEqual({
      phase: "count-in",
      beatsLeft: 3,
    });
  });

  it("rounds a partial beat up, so the count never shows 0 early", () => {
    expect(getRecordProgress(TARGET - 0.1, TARGET, LOOP, timing)).toEqual({
      phase: "count-in",
      beatsLeft: 1,
    });
  });

  it("is recording bar 1 exactly at the target", () => {
    expect(getRecordProgress(TARGET, TARGET, LOOP, timing)).toEqual({
      phase: "recording",
      bar: 1,
      elapsed: 0,
      fraction: 0,
    });
  });

  it("reports the bar and how much of the loop is done", () => {
    const progress = getRecordProgress(TARGET + 5, TARGET, LOOP, timing);
    expect(progress).toEqual({ phase: "recording", bar: 3, elapsed: 5, fraction: 0.625 });
  });

  it("stays on the last bar and full once the loop is over", () => {
    expect(getRecordProgress(TARGET + 8.4, TARGET, LOOP, timing)).toEqual({
      phase: "recording",
      bar: 4,
      elapsed: 8,
      fraction: 1,
    });
  });

  it("counts bars from the bar the take started at", () => {
    // Started at bar 3; 2.5 s in is one bar later.
    expect(getRecordProgress(TARGET + 2.5, TARGET, LOOP, timing, 3)).toMatchObject({ bar: 4 });
  });

  it("wraps back to bar 1 after the loop's last bar", () => {
    expect(getRecordProgress(TARGET + 5, TARGET, LOOP, timing, 3)).toMatchObject({ bar: 1 });
  });
});
