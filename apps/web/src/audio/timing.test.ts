import { describe, expect, it } from "vitest";
import { chooseStartTime, getLoopPosition, nextLoopStart, type LoopTiming } from "./timing";

// The sample loop: 120 BPM, 4/4, 4 bars. One beat = 0.5 s, one loop = 8 s.
const sample: LoopTiming = { bpm: 120, beatsPerBar: 4, bars: 4 };
const start = 10; // pretend playback started 10 s into the AudioContext clock

describe("getLoopPosition", () => {
  it("is on bar 1, beat 1 at the moment playback starts", () => {
    expect(getLoopPosition(start, start, sample)).toEqual({ bar: 1, beat: 1 });
  });

  it("moves to beat 2 after one beat (0.5 s at 120 BPM)", () => {
    expect(getLoopPosition(start + 0.5, start, sample)).toEqual({ bar: 1, beat: 2 });
  });

  it("stays on a beat until the next one begins", () => {
    expect(getLoopPosition(start + 0.49, start, sample)).toEqual({ bar: 1, beat: 1 });
  });

  it("moves to bar 2 after one bar (2 s)", () => {
    expect(getLoopPosition(start + 2, start, sample)).toEqual({ bar: 2, beat: 1 });
  });

  it("is on the last beat just before the loop ends", () => {
    expect(getLoopPosition(start + 7.99, start, sample)).toEqual({ bar: 4, beat: 4 });
  });

  it("wraps back to bar 1 when the loop repeats (8 s)", () => {
    expect(getLoopPosition(start + 8, start, sample)).toEqual({ bar: 1, beat: 1 });
  });

  it("still lines up after many repeats (5 minutes)", () => {
    // 300 s = 37.5 loops, so halfway through: bar 3, beat 1.
    expect(getLoopPosition(start + 300, start, sample)).toEqual({ bar: 3, beat: 1 });
  });

  it("works with other tempos and time signatures (90 BPM, 3/4)", () => {
    const waltz: LoopTiming = { bpm: 90, beatsPerBar: 3, bars: 2 };
    // One beat = 60/90 s. Beat 4 overall = bar 2, beat 1.
    expect(getLoopPosition(start + 3 * (60 / 90), start, waltz)).toEqual({ bar: 2, beat: 1 });
  });

  it("shows bar 1, beat 1 before playback has started", () => {
    expect(getLoopPosition(start - 0.3, start, sample)).toEqual({ bar: 1, beat: 1 });
  });
});

describe("chooseStartTime", () => {
  it("never picks a time in the past", () => {
    expect(chooseStartTime(5)).toBeGreaterThanOrEqual(5);
  });
});

describe("nextLoopStart", () => {
  // 120 BPM, 4/4, 4 bars: a beat is 0.5 s and the loop is 8 s. Started at 10.
  const timing = { bpm: 120, beatsPerBar: 4, bars: 4 };

  it("picks the next bar 1 partway through a loop", () => {
    expect(nextLoopStart(13, 10, timing)).toBe(18);
  });

  it("skips a bar 1 that is less than one beat away", () => {
    expect(nextLoopStart(17.9, 10, timing)).toBe(26);
  });

  it("keeps a bar 1 that is exactly one beat away", () => {
    expect(nextLoopStart(17.5, 10, timing)).toBe(18);
  });

  it("waits for the next bar 1 when pressed exactly on one", () => {
    expect(nextLoopStart(18, 10, timing)).toBe(26);
  });

  it("uses the first bar 1 when the loop hasn't started yet", () => {
    expect(nextLoopStart(5, 10, timing)).toBe(10);
  });

  it("works with other tempos and time signatures (90 BPM, 3/4, 2 bars = 4 s)", () => {
    expect(nextLoopStart(1, 0, { bpm: 90, beatsPerBar: 3, bars: 2 })).toBe(4);
  });
});
