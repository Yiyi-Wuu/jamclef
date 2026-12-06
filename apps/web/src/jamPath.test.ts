import { describe, expect, it } from "vitest";
import { jamIdFromPath, jamPath } from "./jamPath";

const ID = "6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11";

describe("jamIdFromPath", () => {
  it("reads the id from a share link", () => {
    expect(jamIdFromPath(jamPath(ID))).toBe(ID);
    expect(jamIdFromPath(`/jam/${ID}/`)).toBe(ID);
  });

  it("ignores other pages and malformed ids", () => {
    expect(jamIdFromPath("/")).toBeNull();
    expect(jamIdFromPath("/jam/abc")).toBeNull();
    expect(jamIdFromPath(`/jam/${ID}/extra`)).toBeNull();
  });
});
