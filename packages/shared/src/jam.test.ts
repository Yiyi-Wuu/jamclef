import { describe, expect, it } from "vitest";
import {
  MAX_AUDIO_BYTES,
  audioKeySchema,
  audioUploadRequestSchema,
  createJamRequestSchema,
  createLayerRequestSchema,
  jamSchema,
  layerMixSchema,
  beatSeconds,
  loopSeconds,
  timeSignature,
  loopTimingSchema,
  mixProblem,
} from "./jam";

// 120 BPM, 4/4, 4 bars: the loop is 8 s.
const TIMING = { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 };
const AUDIO_KEY = "audio/6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11.wav";
const AUDIO_URL = "http://localhost:8333/jamclef-audio/x.wav";
const MIX = { volume: 0.8, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 };

describe("loopSeconds", () => {
  it("works out the loop length from the tempo", () => {
    expect(loopSeconds(TIMING)).toBe(8);
  });
});

describe("beatSeconds", () => {
  it("counts quarter notes per minute, like Ableton and Logic", () => {
    expect(beatSeconds({ bpm: 120, beatUnit: 4 })).toBe(0.5);
    expect(beatSeconds({ bpm: 120, beatUnit: 8 })).toBe(0.25);
    expect(beatSeconds({ bpm: 120, beatUnit: 2 })).toBe(1);
  });

  it("makes a 6/8 bar three quarter notes long", () => {
    expect(loopSeconds({ bpm: 120, beatsPerBar: 6, beatUnit: 8, bars: 2 })).toBe(3);
  });
});

describe("timeSignature", () => {
  it("writes the signature as musicians do", () => {
    expect(timeSignature({ beatsPerBar: 6, beatUnit: 8 })).toBe("6/8");
    expect(timeSignature(TIMING)).toBe("4/4");
  });
});

describe("loopTimingSchema", () => {
  it("accepts a normal loop", () => {
    expect(loopTimingSchema.parse(TIMING)).toEqual(TIMING);
  });

  it("takes the usual bottom numbers only", () => {
    expect(loopTimingSchema.safeParse({ ...TIMING, beatsPerBar: 6, beatUnit: 8 }).success).toBe(
      true,
    );
    expect(loopTimingSchema.safeParse({ ...TIMING, beatUnit: 3 }).success).toBe(false);
    expect(loopTimingSchema.safeParse({ bpm: 120, beatsPerBar: 4, bars: 4 }).success).toBe(false);
  });

  it("rejects half bars and zero tempo", () => {
    expect(loopTimingSchema.safeParse({ ...TIMING, bars: 2.5 }).success).toBe(false);
    expect(loopTimingSchema.safeParse({ ...TIMING, bpm: 0 }).success).toBe(false);
  });

  it("rejects loops longer than 5 minutes", () => {
    // 30 BPM, 16 beats a bar, 64 bars is over 34 minutes.
    expect(
      loopTimingSchema.safeParse({ bpm: 30, beatsPerBar: 16, beatUnit: 4, bars: 64 }).success,
    ).toBe(false);
  });
});

describe("layerMixSchema", () => {
  it("accepts a normal mix", () => {
    expect(layerMixSchema.parse(MIX)).toEqual(MIX);
  });

  it("accepts an upload that starts with silence", () => {
    expect(layerMixSchema.safeParse({ ...MIX, audioStart: -1.5 }).success).toBe(true);
  });

  it("rejects a trim that ends before it starts", () => {
    expect(layerMixSchema.safeParse({ ...MIX, trimStart: 5, trimEnd: 3 }).success).toBe(false);
  });

  it("rejects a trim shorter than 50 ms", () => {
    expect(layerMixSchema.safeParse({ ...MIX, trimStart: 1, trimEnd: 1.01 }).success).toBe(false);
  });

  it("rejects volume above full", () => {
    expect(layerMixSchema.safeParse({ ...MIX, volume: 1.5 }).success).toBe(false);
  });
});

describe("mixProblem", () => {
  it("is fine when everything fits in the loop", () => {
    expect(mixProblem(MIX, 8)).toBeNull();
  });

  it("catches an offset or trim past the end of the loop", () => {
    expect(mixProblem({ ...MIX, offset: 8 }, 8)).not.toBeNull();
    expect(mixProblem({ ...MIX, trimEnd: 9 }, 8)).not.toBeNull();
  });
});

describe("request schemas", () => {
  it("trims spaces from a jam title and rejects an empty one", () => {
    expect(
      createJamRequestSchema.parse({
        title: "  Sunday groove ",
        timing: TIMING,
        audioKey: AUDIO_KEY,
        layers: [],
      }).title,
    ).toBe("Sunday groove");
    expect(
      createJamRequestSchema.safeParse({
        title: "   ",
        timing: TIMING,
        audioKey: AUDIO_KEY,
        layers: [],
      }).success,
    ).toBe(false);
  });

  it("only allows takes and uploads", () => {
    const layer = { name: "Bass", kind: "take", mix: MIX, audioKey: AUDIO_KEY };
    expect(createLayerRequestSchema.safeParse(layer).success).toBe(true);
    expect(createLayerRequestSchema.safeParse({ ...layer, kind: "video" }).success).toBe(false);
  });

  it("limits how many layers a jam is saved with", () => {
    const layer = { name: "Bass", kind: "take", mix: MIX, audioKey: AUDIO_KEY };
    const jam = { title: "Sunday groove", timing: TIMING, audioKey: AUDIO_KEY };
    const layers = (count: number) => Array.from({ length: count }, () => layer);
    expect(createJamRequestSchema.safeParse({ ...jam, layers: layers(30) }).success).toBe(true);
    expect(createJamRequestSchema.safeParse({ ...jam, layers: layers(31) }).success).toBe(false);
  });
});

describe("jamSchema", () => {
  it("accepts a saved jam with a layer", () => {
    const jamId = "6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11";
    const jam = {
      id: jamId,
      title: "Sunday groove",
      owner: { id: "user-1", name: "Ada" },
      access: "link",
      canAddLayers: true,
      isHidden: false,
      timing: TIMING,
      audioUrl: AUDIO_URL,
      flacUrl: null,
      loudnessLufs: null,
      coverUrl: null,
      createdAt: "2026-12-03T10:00:00.000Z",
      layers: [
        {
          id: "0b7e4d0a-3c55-4f7e-8c1a-2d9e6f4a7b30",
          jamId,
          name: "Bass",
          kind: "take",
          mix: MIX,
          audioUrl: AUDIO_URL,
          flacUrl: AUDIO_URL,
          loudnessLufs: -14.2,
          status: "pending",
          author: { id: "user-2", name: "Ben" },
          createdAt: "2026-12-03T10:05:00.000Z",
        },
      ],
    };
    expect(jamSchema.parse(jam)).toEqual(jam);
  });
});

describe("audioUploadRequestSchema", () => {
  it("accepts a normal file size", () => {
    expect(audioUploadRequestSchema.safeParse({ byteSize: 1_000_000 }).success).toBe(true);
  });

  it("rejects empty and oversized files", () => {
    expect(audioUploadRequestSchema.safeParse({ byteSize: 0 }).success).toBe(false);
    expect(audioUploadRequestSchema.safeParse({ byteSize: MAX_AUDIO_BYTES + 1 }).success).toBe(
      false,
    );
  });
});

describe("audioKeySchema", () => {
  it("accepts keys the upload route hands out", () => {
    expect(audioKeySchema.safeParse(AUDIO_KEY).success).toBe(true);
  });

  it("rejects paths to other files", () => {
    expect(audioKeySchema.safeParse("audio/../secrets.wav").success).toBe(false);
    expect(audioKeySchema.safeParse("other/6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11.wav").success).toBe(
      false,
    );
  });
});
