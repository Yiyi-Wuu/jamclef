import { describe, expect, it } from "vitest";
import { centerSquare } from "./makeCover";

describe("centerSquare", () => {
  it("takes the middle of a wide picture", () => {
    expect(centerSquare(1600, 900)).toEqual({ x: 350, y: 0, size: 900 });
  });

  it("takes the middle of a tall picture", () => {
    expect(centerSquare(900, 1600)).toEqual({ x: 0, y: 350, size: 900 });
  });

  it("keeps a square picture whole", () => {
    expect(centerSquare(500, 500)).toEqual({ x: 0, y: 0, size: 500 });
  });

  it("lands on whole pixels", () => {
    expect(centerSquare(1001, 500)).toEqual({ x: 250, y: 0, size: 500 });
  });
});
