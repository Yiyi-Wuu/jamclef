import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Metronome } from "./Metronome";

const count = (html: string, text: string) => html.split(text).length - 1;

describe("Metronome", () => {
  it("shows one light per beat", () => {
    const html = renderToString(<Metronome beatsPerBar={3} activeBeat={null} />);
    expect(count(html, "metronome-light")).toBe(3);
  });

  it("lights only the current beat", () => {
    const html = renderToString(<Metronome beatsPerBar={4} activeBeat={2} />);
    expect(count(html, "is-active")).toBe(1);
  });

  it("lights nothing when stopped", () => {
    const html = renderToString(<Metronome beatsPerBar={4} activeBeat={null} />);
    expect(html).not.toContain("is-active");
  });
});
