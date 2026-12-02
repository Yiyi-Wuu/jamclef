import { describe, expect, it } from "vitest";
import { formatOffset, layerPosition, signedOffset, snapToBeat, wrapTime } from "./layerOffset";

// 120 BPM, 4/4, 4 bars: a beat is 0.5 s and the loop is 8 s.
const LOOP = 8;
const BEAT = 0.5;

describe("wrapTime", () => {
  it("leaves times inside the loop alone", () => {
    expect(wrapTime(3, LOOP)).toBe(3);
  });

  it("wraps times past the end back to the start", () => {
    expect(wrapTime(9, LOOP)).toBe(1);
  });

  it("wraps negative times to the end of the loop", () => {
    expect(wrapTime(-1, LOOP)).toBe(7);
  });
});

describe("layerPosition", () => {
  it("plays from the start when the layer hasn't moved", () => {
    expect(layerPosition(0, 0, LOOP)).toBe(0);
  });

  it("is behind the mix by the offset when moved later", () => {
    // 3 s into the mix, a layer moved 1 s later is at its 2 s point.
    expect(layerPosition(3, 1, LOOP)).toBe(2);
  });

  it("wraps around when the layer is moved past the mix position", () => {
    // At the mix start, a layer moved 1 s later is 1 s from its end.
    expect(layerPosition(0, 1, LOOP)).toBe(7);
  });
});

describe("signedOffset", () => {
  it("shows a small move later as positive", () => {
    expect(signedOffset(0.25, LOOP)).toBe(0.25);
  });

  it("shows a move most of the way around as a small move earlier", () => {
    expect(signedOffset(7.75, LOOP)).toBe(-0.25);
  });
});

describe("snapToBeat", () => {
  it("rounds to the nearest beat", () => {
    expect(snapToBeat(1.2, BEAT)).toBe(1);
    expect(snapToBeat(1.3, BEAT)).toBe(1.5);
  });
});

describe("formatOffset", () => {
  it("says when a layer hasn't moved", () => {
    expect(formatOffset(0, LOOP, BEAT)).toBe("No shift");
  });

  it("shows small moves in milliseconds", () => {
    expect(formatOffset(0.012, LOOP, BEAT)).toBe("+12 ms");
    expect(formatOffset(LOOP - 0.03, LOOP, BEAT)).toBe("−30 ms");
  });

  it("shows whole-beat moves in beats", () => {
    expect(formatOffset(0.5, LOOP, BEAT)).toBe("+1 beat");
    expect(formatOffset(LOOP - 1, LOOP, BEAT)).toBe("−2 beats");
  });
});
