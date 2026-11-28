import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renders the title", () => {
    // Renders the component to HTML text, so no browser is needed.
    expect(renderToString(<App />)).toContain("JamClef");
  });
});
