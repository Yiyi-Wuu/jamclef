import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TopBar } from "./TopBar";

describe("TopBar", () => {
  it("links to Explore and My jams, and marks the current tab", () => {
    const html = renderToString(<TopBar current="explore" />);
    expect(html).toContain('href="/explore" aria-current="page"');
    expect(html).toMatch(/href="\/feed"[^>]*>Feed/);
    expect(html).toMatch(/href="\/"[^>]*>My jams/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it("marks no tab on other pages", () => {
    expect(renderToString(<TopBar />)).not.toContain("aria-current");
  });
});
