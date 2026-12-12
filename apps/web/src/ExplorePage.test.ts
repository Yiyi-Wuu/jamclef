import { describe, expect, it } from "vitest";
import { searchFrom } from "./ExplorePage";

const EMPTY = {
  q: "",
  bpmMin: "",
  bpmMax: "",
  beatsPerBar: "",
  beatUnit: "",
  postedWithin: "",
};

describe("searchFrom", () => {
  it("leaves out empty fields", () => {
    expect(searchFrom(EMPTY)).toEqual({ search: {} });
    expect(searchFrom({ ...EMPTY, q: "   " })).toEqual({ search: {} });
  });

  it("turns typed numbers into numbers", () => {
    expect(
      searchFrom({ ...EMPTY, q: "groove", bpmMin: "90", bpmMax: "120", beatsPerBar: "4" }),
    ).toEqual({
      search: { q: "groove", bpmMin: 90, bpmMax: 120, beatsPerBar: 4 },
    });
  });

  it("turns a time signature into its two numbers", () => {
    expect(searchFrom({ ...EMPTY, beatsPerBar: "6", beatUnit: "8" })).toEqual({
      search: { beatsPerBar: 6, beatUnit: 8 },
    });
    expect(searchFrom({ ...EMPTY, beatUnit: "5" })).toHaveProperty("problem");
  });

  it("keeps the posted-within choice", () => {
    expect(searchFrom({ ...EMPTY, postedWithin: "week" })).toEqual({
      search: { postedWithin: "week" },
    });
  });

  it("explains a backwards or out-of-range BPM", () => {
    expect(searchFrom({ ...EMPTY, bpmMin: "150", bpmMax: "100" })).toHaveProperty("problem");
    expect(searchFrom({ ...EMPTY, bpmMin: "5" })).toHaveProperty("problem");
  });
});
