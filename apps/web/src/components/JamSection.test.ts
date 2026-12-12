import type { JamSummary } from "@jamclef/shared";
import { describe, expect, it } from "vitest";
import { jamDetails, layerNews } from "./JamSection";

function summary(overrides: Partial<JamSummary> = {}): JamSummary {
  return {
    id: "6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11",
    title: "Sunday groove",
    owner: { id: "user-1", name: "Ada" },
    timing: { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 1 },
    access: "link",
    isHidden: false,
    approvedLayers: 0,
    pendingLayers: 0,
    declinedLayers: 0,
    waveform: null,
    coverUrl: null,
    createdAt: "2026-12-06T12:00:00.000Z",
    ...overrides,
  };
}

describe("jamDetails", () => {
  it("shows the timing, and the owner on someone else's jam", () => {
    expect(jamDetails(summary(), "owner")).toMatch(/^120 BPM · 4\/4 · 1 bar · /);
    expect(jamDetails(summary(), "contributor")).toMatch(/^by Ada · 120 BPM/);
  });
});

describe("jamDetails on other lists", () => {
  it("marks the owner's jams that are on Explore or restricted", () => {
    expect(jamDetails(summary({ access: "public" }), "owner")).toMatch(/· On Explore$/);
    expect(jamDetails(summary({ access: "private" }), "owner")).toMatch(/· Restricted$/);
    expect(jamDetails(summary(), "owner")).not.toMatch(/Explore|Restricted/);
  });

  it("tells owners when a moderator hid their jam", () => {
    expect(jamDetails(summary({ isHidden: true, access: "public" }), "owner")).toMatch(
      /· Hidden by a moderator$/,
    );
  });

  it("shows who made a public jam", () => {
    expect(jamDetails(summary(), "public")).toMatch(/^by Ada · /);
  });
});

describe("layerNews", () => {
  it("shows only the approved layers on Explore", () => {
    expect(layerNews(summary({ approvedLayers: 2 }), "public")).toBe("2 layers");
  });

  it("tells the owner how many layers are waiting for them", () => {
    expect(layerNews(summary({ approvedLayers: 3, pendingLayers: 2 }), "owner")).toBe(
      "3 layers · 2 waiting for you",
    );
    expect(layerNews(summary({ approvedLayers: 1 }), "owner")).toBe("1 layer");
  });

  it("tells a contributor what happened to their layers", () => {
    const jam = summary({ approvedLayers: 1, pendingLayers: 0, declinedLayers: 2 });
    expect(layerNews(jam, "contributor")).toBe("Your layers: 1 approved, 2 declined");
    expect(layerNews(summary(), "contributor")).toBeNull();
  });
});
