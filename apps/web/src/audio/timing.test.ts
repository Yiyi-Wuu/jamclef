// Tests for YOUR timing code in timing.ts.
// They describe the expected behavior. They are skipped until you write the
// logic: change "describe.skip" to "describe", then run `npm test`.
// Add your own cases too, especially for the questions marked "todo".
import { describe, expect, it } from "vitest";
import { chooseStartTime, getLoopPosition, type LoopTiming } from "./timing";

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

describe.skip("chooseStartTime", () => {
  it("never picks a time in the past", () => {
    expect(chooseStartTime(5)).toBeGreaterThanOrEqual(5);
  });

  it.todo("decide: should playback start slightly in the future, and by how much? Why?");
});
