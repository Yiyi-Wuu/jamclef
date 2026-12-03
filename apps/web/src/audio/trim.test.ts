import { describe, expect, it } from "vitest";
import { renderClip, clampTrim, isTrimmed, MIN_TRIM_SECONDS } from "./trim";

describe("clampTrim", () => {
  it("leaves a sensible trim alone", () => {
    expect(clampTrim(1, 3, 8)).toEqual({ start: 1, end: 3 });
  });

  it("keeps the trim inside the layer", () => {
    expect(clampTrim(-1, 9, 8)).toEqual({ start: 0, end: 8 });
  });

  it("never lets the kept part get shorter than the minimum", () => {
    const trim = clampTrim(3, 3, 8);
    expect(trim.end - trim.start).toBeCloseTo(MIN_TRIM_SECONDS);
  });
});

describe("isTrimmed", () => {
  it("is false for the whole layer", () => {
    expect(isTrimmed({ start: 0, end: 8 }, 8)).toBe(false);
  });

  it("is true when either edge has moved", () => {
    expect(isTrimmed({ start: 1, end: 8 }, 8)).toBe(true);
    expect(isTrimmed({ start: 0, end: 7 }, 8)).toBe(true);
  });
});

const ones = new Float32Array(100).fill(1);

describe("renderClip: trimming", () => {
  // 1000 samples per second keeps the numbers easy: 5 ms fade = 5 samples.
  const RATE = 1000;

  it("silences everything outside the trim", () => {
    const out = renderClip(ones, RATE, { start: 0.02, end: 0.08 });
    expect(out[19]).toBe(0);
    expect(out[80]).toBe(0);
    expect(out[50]).toBe(1);
  });

  it("fades in and out at the cuts", () => {
    const out = renderClip(ones, RATE, { start: 0.02, end: 0.08 });
    expect(out[20]).toBe(0); // fade-in starts at silence
    expect(out[22]).toBeCloseTo(0.4);
    expect(out[25]).toBe(1); // fade is over
    expect(out[79]).toBe(0); // fade-out ends at silence
  });

  it("doesn't fade where the layer loops into itself", () => {
    const out = renderClip(ones, RATE, { start: 0, end: 0.05 });
    expect(out[0]).toBe(1);
    expect(out[49]).toBe(0);
  });

  it("doesn't change the original samples", () => {
    renderClip(ones, RATE, { start: 0.02, end: 0.08 });
    expect(ones[0]).toBe(1);
  });
});

describe("renderClip: moving", () => {
  const RATE = 1000;
  const ramp = Float32Array.from({ length: 100 }, (_, i) => i + 1); // 1, 2, …, 100
  const whole = { start: 0, end: 0.1 };

  it("rotates the audio later, bringing its end round to the start", () => {
    const out = renderClip(ramp, RATE, whole, 0.03);
    expect(out[30]).toBe(1); // the layer's first sample now plays at position 30
    expect(out[0]).toBe(71); // its last 30 samples come round to the start
    expect(out[99]).toBe(70);
  });

  it("keeps all of the audio when untrimmed, however far it's moved", () => {
    const out = renderClip(ramp, RATE, whole, 0.37);
    expect([...out].sort((a, b) => a - b)).toEqual([...ramp]);
  });

  it("treats a move earlier as a rotation the other way", () => {
    expect(renderClip(ramp, RATE, whole, -0.03)[0]).toBe(31);
  });

  it("keeps the trim window in place while the audio moves under it", () => {
    // Window 0.02–0.04 s on the timeline; audio moved 0.05 s later.
    const out = renderClip(ramp, RATE, { start: 0.02, end: 0.04 }, 0.05);
    expect(out[19]).toBe(0);
    expect(out[30]).toBe(81); // position 30 plays the layer's sample 30 - 50 + 100 = 80
    expect(out[40]).toBe(0);
  });
});
