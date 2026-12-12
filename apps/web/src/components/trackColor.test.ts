import { describe, expect, it } from "vitest";
import { jamColor, trackColor } from "./trackColor";

describe("trackColor", () => {
  it("gives the loop the accent and cycles layers through the rest", () => {
    expect([0, 1, 2, 6, 7, 8].map(trackColor)).toEqual([
      "var(--track-0)",
      "var(--track-1)",
      "var(--track-2)",
      "var(--track-6)",
      "var(--track-1)",
      "var(--track-2)",
    ]);
  });
});

describe("jamColor", () => {
  it("always picks the same color for the same jam", () => {
    const id = "6f1c2a4e-0b7d-4c1e-9f3a-2d5e8b7c1a90";
    expect(jamColor(id)).toBe(jamColor(id));
    expect(jamColor(id)).toMatch(/^var\(--track-[0-6]\)$/);
  });
});
