import { describe, expect, it } from "vitest";
import { parseLoudness } from "./ffmpeg";

const report = (inputI: string) => `[Parsed_loudnorm_0 @ 0x1]
{
	"input_i" : "${inputI}",
	"input_tp" : "-18.06",
	"target_offset" : "0.05"
}`;

describe("parseLoudness", () => {
  it("reads the measured loudness", () => {
    expect(parseLoudness(`size=0kB\n${report("-21.75")}`)).toBe(-21.75);
  });

  it("gives null for silence", () => {
    expect(parseLoudness(report("-inf"))).toBeNull();
  });

  it("fails when there's no report", () => {
    expect(() => parseLoudness("nothing here")).toThrow(/no loudness report/);
  });
});
