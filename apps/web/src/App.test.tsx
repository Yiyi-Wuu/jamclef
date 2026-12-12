import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";

const LOOP = {
  title: "Sample beat",
  url: "/loop.wav",
  timing: { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 },
};

describe("App", () => {
  // Renders the component to HTML text, so no browser is needed.
  // Effects (like loading audio) don't run here, so it shows the loading state.
  it("renders the player in its loading state", () => {
    const html = renderToString(<App loop={LOOP} />);
    expect(html).toContain("JamClef");
    expect(html).toContain("120 BPM");
    expect(html).toContain("Loading loop");
    expect(html).toContain("Save &amp; share");
  });
});
