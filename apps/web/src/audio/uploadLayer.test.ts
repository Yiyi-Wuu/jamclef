import { describe, expect, it } from "vitest";
import {
  audioStartAfterDrag,
  audioStartRange,
  clampAudioStart,
  dragWindowStart,
  formatAudioStart,
  formatFileTime,
  latestAudioStart,
  layerNameFromFile,
  mixToMono,
} from "./uploadLayer";

describe("mixToMono", () => {
  it("averages the channels", () => {
    const left = Float32Array.from([1, 0, 0.5]);
    const right = Float32Array.from([0, 1, 0.5]);
    expect(Array.from(mixToMono([left, right]))).toEqual([0.5, 0.5, 0.5]);
  });

  it("leaves mono audio unchanged", () => {
    const mono = Float32Array.from([0.25, -0.5]);
    expect(Array.from(mixToMono([mono]))).toEqual([0.25, -0.5]);
  });

  it("returns nothing for no channels", () => {
    expect(mixToMono([])).toHaveLength(0);
  });
});

describe("layerNameFromFile", () => {
  it("drops the extension", () => {
    expect(layerNameFromFile("bassline.wav")).toBe("bassline");
  });

  it("keeps dots that aren't the extension", () => {
    expect(layerNameFromFile("take 2.final.mp3")).toBe("take 2.final");
  });

  it("shortens long names", () => {
    const name = layerNameFromFile(`${"a".repeat(60)}.wav`);
    expect(name).toHaveLength(40);
    expect(name.endsWith("…")).toBe(true);
  });

  it("falls back to a default name", () => {
    expect(layerNameFromFile(".wav")).toBe("Upload");
  });
});

describe("formatFileTime", () => {
  it("shows seconds with one decimal", () => {
    expect(formatFileTime(4)).toBe("0:04.0");
  });

  it("shows minutes past a minute", () => {
    expect(formatFileTime(83.46)).toBe("1:23.5");
  });

  it("rounds up into the next minute cleanly", () => {
    expect(formatFileTime(59.97)).toBe("1:00.0");
  });
});

describe("latestAudioStart", () => {
  it("leaves room for a whole loop at the end of the file", () => {
    // A 240 s file and a 20 s loop at 1000 samples per second.
    expect(latestAudioStart(240_000, 20_000, 1000)).toBe(220);
  });

  it("is 0 when the file is no longer than the loop", () => {
    expect(latestAudioStart(15_000, 20_000, 1000)).toBe(0);
  });
});

// A 240 s song over a 20 s loop.
const range = audioStartRange(240, 20);

describe("audioStartRange", () => {
  it("lets the song start up to just before the loop's end", () => {
    expect(range.earliest).toBeCloseTo(-19.95);
  });

  it("lets the loop start up to just before the song's end", () => {
    expect(range.latest).toBeCloseTo(239.95);
  });

  it("works for a file shorter than the loop", () => {
    const short = audioStartRange(5, 20);
    expect(short.earliest).toBeCloseTo(-19.95);
    expect(short.latest).toBeCloseTo(4.95);
  });
});

describe("clampAudioStart", () => {
  it("leaves a start inside the range alone", () => {
    expect(clampAudioStart(-3, range)).toBe(-3);
    expect(clampAudioStart(100, range)).toBe(100);
  });

  it("keeps some of the song in the loop", () => {
    expect(clampAudioStart(-50, range)).toBe(range.earliest);
    expect(clampAudioStart(500, range)).toBe(range.latest);
  });
});

describe("dragWindowStart", () => {
  it("keeps the point that was grabbed under the pointer", () => {
    // Grabbed 5 s into the window, pointer now at 30 s: the window starts at 25 s.
    expect(dragWindowStart(30, 5, range)).toBe(25);
  });

  it("can hang off the start of the file", () => {
    expect(dragWindowStart(2, 5, range)).toBe(-3);
  });

  it("stops where only a little of the song is left in the loop", () => {
    expect(dragWindowStart(-30, 0, range)).toBe(range.earliest);
    expect(dragWindowStart(300, 5, range)).toBe(range.latest);
  });
});

describe("audioStartAfterDrag", () => {
  const beat = 0.5;

  it("plays the song later when dragged right", () => {
    expect(audioStartAfterDrag(4, 1.5, beat, false, range)).toBe(2.5);
  });

  it("brings in later parts of the song when dragged left", () => {
    expect(audioStartAfterDrag(4, -16, beat, false, range)).toBe(20);
  });

  it("starts the song partway into the loop when dragged right past its start", () => {
    expect(audioStartAfterDrag(0, 1.2, beat, false, range)).toBeCloseTo(-1.2);
  });

  it("moves by whole beats with snapping", () => {
    // 0.7 s is closer to 1 beat (0.5 s) than to 2.
    expect(audioStartAfterDrag(4, 0.7, beat, true, range)).toBe(3.5);
    expect(audioStartAfterDrag(4, -0.8, beat, true, range)).toBe(5);
  });

  it("stays inside the range", () => {
    expect(audioStartAfterDrag(0, 40, beat, false, range)).toBe(range.earliest);
    expect(audioStartAfterDrag(230, -40, beat, false, range)).toBe(range.latest);
  });
});

describe("formatAudioStart", () => {
  it("says where in the song the loop starts", () => {
    expect(formatAudioStart(4)).toBe("from 0:04.0");
    expect(formatAudioStart(0)).toBe("from 0:00.0");
  });

  it("says how far into the loop the song starts", () => {
    expect(formatAudioStart(-1.2)).toBe("starts +1.2 s");
  });

  it("treats a tiny delay as no delay", () => {
    expect(formatAudioStart(-0.04)).toBe("from 0:00.0");
  });
});
