// The shapes of a saved jam and its layers.
//
// A jam is a loop with a tempo. Layers are recordings or uploads that play on
// top of it. These schemas only describe the small facts (timing, names, mix
// settings). The audio itself lives in file storage, not here.
import { z } from "zod";

/** Longest loop allowed, in seconds. Matches the longest upload the website accepts. */
export const MAX_LOOP_SECONDS = 5 * 60;
/** Shortest part of a layer that can be left after trimming, in seconds. */
export const MIN_TRIM_SECONDS = 0.05;
export const MAX_TITLE_LENGTH = 100;
export const MAX_LAYER_NAME_LENGTH = 100;

/** Seconds that one pass of the loop lasts. */
export function loopSeconds(timing: { bpm: number; beatsPerBar: number; bars: number }): number {
  return (60 / timing.bpm) * timing.beatsPerBar * timing.bars;
}

export const loopTimingSchema = z
  .object({
    bpm: z.number().min(30).max(300),
    beatsPerBar: z.int().min(1).max(16),
    bars: z.int().min(1).max(64),
  })
  .refine((timing) => loopSeconds(timing) <= MAX_LOOP_SECONDS, {
    message: `The loop must be at most ${MAX_LOOP_SECONDS} seconds long`,
  });

export type LoopTiming = z.infer<typeof loopTimingSchema>;

/**
 * How a layer sits in the mix. All times are in seconds.
 * - offset: how far a recorded take is rotated later in the loop.
 * - trimStart / trimEnd: the part of the loop where the layer is heard.
 * - audioStart: for uploads, where in the file the loop's audio starts.
 *   Negative means silence before the song begins.
 */
export const layerMixSchema = z
  .object({
    volume: z.number().min(0).max(1),
    muted: z.boolean(),
    offset: z.number().min(0),
    trimStart: z.number().min(0),
    trimEnd: z.number().positive(),
    audioStart: z.number(),
  })
  .refine((mix) => mix.trimEnd - mix.trimStart >= MIN_TRIM_SECONDS, {
    message: `The trimmed part must be at least ${MIN_TRIM_SECONDS} seconds long`,
    path: ["trimEnd"],
  });

export type LayerMix = z.infer<typeof layerMixSchema>;

/** A take is recorded in the browser. An upload is a file someone added. */
export const layerKindSchema = z.enum(["take", "upload"]);
export type LayerKind = z.infer<typeof layerKindSchema>;

/**
 * Where an audio file is stored, as handed out by the API's upload route.
 * The exact format stops a request from pointing at any other file.
 */
export const audioKeySchema = z
  .string()
  .regex(/^audio\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.wav$/);

const titleSchema = z.string().trim().min(1).max(MAX_TITLE_LENGTH);
const layerNameSchema = z.string().trim().min(1).max(MAX_LAYER_NAME_LENGTH);

/** What the website sends to save a new jam. */
export const createJamRequestSchema = z.object({
  title: titleSchema,
  timing: loopTimingSchema,
  audioKey: audioKeySchema,
});
export type CreateJamRequest = z.infer<typeof createJamRequestSchema>;

/** What the website sends to add a layer to a jam. */
export const createLayerRequestSchema = z.object({
  name: layerNameSchema,
  kind: layerKindSchema,
  mix: layerMixSchema,
  audioKey: audioKeySchema,
});
export type CreateLayerRequest = z.infer<typeof createLayerRequestSchema>;

/**
 * A saved layer, as the API returns it. `audioUrl` is a short-lived link for
 * downloading its audio.
 */
export const layerSchema = z.object({
  id: z.uuid(),
  jamId: z.uuid(),
  name: layerNameSchema,
  kind: layerKindSchema,
  mix: layerMixSchema,
  audioUrl: z.url(),
  createdAt: z.iso.datetime(),
});
export type Layer = z.infer<typeof layerSchema>;

/** A saved jam with all its layers, as the API returns it. */
export const jamSchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  timing: loopTimingSchema,
  audioUrl: z.url(),
  layers: z.array(layerSchema),
  createdAt: z.iso.datetime(),
});
export type Jam = z.infer<typeof jamSchema>;

/**
 * Checks the parts of a layer's mix that depend on its jam's loop length.
 * The schema above can't do this because a layer on its own doesn't know
 * how long the loop is. Returns a reason when something is out of range.
 */
export function mixProblem(mix: LayerMix, loopLength: number): string | null {
  if (mix.offset >= loopLength) return "offset must be shorter than the loop";
  if (mix.trimEnd > loopLength) return "trimEnd must be inside the loop";
  return null;
}

/**
 * Largest audio file the API hands out an upload link for, in bytes.
 * Five minutes of mono 16-bit WAV at 48 kHz is about 29 MB.
 */
export const MAX_AUDIO_BYTES = 64 * 1024 * 1024;

/** What the website sends to get a link for uploading one WAV file. */
export const audioUploadRequestSchema = z.object({
  byteSize: z.int().min(1).max(MAX_AUDIO_BYTES),
});
export type AudioUploadRequest = z.infer<typeof audioUploadRequestSchema>;

/**
 * The API's answer: where the file will be stored (`audioKey`) and a
 * short-lived link the browser sends the file to with an HTTP PUT.
 */
export const audioUploadResponseSchema = z.object({
  audioKey: audioKeySchema,
  uploadUrl: z.url(),
});
export type AudioUploadResponse = z.infer<typeof audioUploadResponseSchema>;

/** The API's answer when a request can't be done. */
export const errorResponseSchema = z.object({
  error: z.string(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
