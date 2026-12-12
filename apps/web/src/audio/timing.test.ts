import { describe, expect, it } from "vitest";
import {
  barSeconds,
  barStartingAt,
  chooseStartTime,
  getLoopPosition,
  nextBarStart,
  type LoopTiming,
} from "./timing";

// The sample loop: 120 BPM, 4/4, 4 bars. One beat = 0.5 s, one loop = 8 s.
const sample: LoopTiming = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };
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
    const waltz: LoopTiming = { bpm: 90, beatsPerBar: 3, beatUnit: 4 as const, bars: 2 };
    // One beat = 60/90 s. Beat 4 overall = bar 2, beat 1.
    expect(getLoopPosition(start + 3 * (60 / 90), start, waltz)).toEqual({ bar: 2, beat: 1 });
  });

  it("counts back from the end of the loop before bar 1 (a count-in)", () => {
    expect(getLoopPosition(start - 0.3, start, sample)).toEqual({ bar: 4, beat: 4 });
    expect(getLoopPosition(start - 2.3, start, sample)).toEqual({ bar: 3, beat: 4 });
  });
});

describe("chooseStartTime", () => {
  it("never picks a time in the past", () => {
    expect(chooseStartTime(5)).toBeGreaterThanOrEqual(5);
  });
});

describe("nextBarStart", () => {
  // 120 BPM, 4/4, 4 bars: a bar is 2 s and the loop is 8 s. Started at 10.
  const timing = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };

  it("starts at the first bar line after a 1-bar count-in", () => {
    // 13 is halfway through bar 2. 13 + 2 = 15, and the next bar line is 16.
    expect(nextBarStart(13, 10, timing, 1)).toBe(16);
  });

  it("gives exactly the count-in when pressed on a bar line", () => {
    expect(nextBarStart(12, 10, timing, 1)).toBe(14);
  });

  it("waits longer for a longer count-in", () => {
    expect(nextBarStart(13, 10, timing, 2)).toBe(18);
    expect(nextBarStart(13, 10, timing, 4)).toBe(22);
  });

  it("never waits much longer than the count-in, even on a long loop", () => {
    // A 64-bar loop at 120 BPM is over 2 minutes long.
    const long = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 64 };
    const start = nextBarStart(13, 10, long, 1);
    expect(start - 13).toBeGreaterThanOrEqual(2);
    expect(start - 13).toBeLessThan(4);
  });

  it("isn't thrown off by rounding error on a bar line", () => {
    expect(nextBarStart(0.1 + 0.2, 0.3, timing, 1)).toBeCloseTo(2.3);
  });

  it("uses the first bar line when the loop hasn't started yet", () => {
    expect(nextBarStart(5, 10, timing, 1)).toBe(10);
  });

  it("works with other tempos and time signatures (90 BPM, 3/4: a bar is 2 s)", () => {
    expect(nextBarStart(1, 0, { bpm: 90, beatsPerBar: 3, beatUnit: 4 as const, bars: 2 }, 1)).toBe(
      4,
    );
  });
});

describe("barStartingAt", () => {
  const timing = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };

  it("numbers bar lines from 1", () => {
    expect(barStartingAt(10, 10, timing)).toBe(1);
    expect(barStartingAt(16, 10, timing)).toBe(4);
  });

  it("wraps back to bar 1 when the loop repeats", () => {
    expect(barStartingAt(18, 10, timing)).toBe(1);
    expect(barStartingAt(22, 10, timing)).toBe(3);
  });
});

describe("6/8", () => {
  const SIX_EIGHT = { bpm: 120, beatsPerBar: 6, beatUnit: 8 as const, bars: 2 };

  it("has bars of 1.5 seconds at 120 BPM", () => {
    expect(barSeconds(SIX_EIGHT)).toBe(1.5);
  });

  it("counts eighth notes: one second in is bar 1, beat 5", () => {
    expect(getLoopPosition(1, 0, SIX_EIGHT)).toEqual({ bar: 1, beat: 5 });
  });

  it("wraps to bar 1 after two bars (3 seconds)", () => {
    expect(getLoopPosition(3, 0, SIX_EIGHT)).toEqual({ bar: 1, beat: 1 });
  });
});
