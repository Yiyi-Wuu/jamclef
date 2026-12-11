// The shapes of a saved jam and its layers. Audio lives in file storage;
// these only describe timing, names and mix settings.
import { z } from "zod";

/** Longest loop allowed, in seconds. Matches the longest upload the website accepts. */
export const MAX_LOOP_SECONDS = 5 * 60;
/** Shortest part of a layer that can be left after trimming, in seconds. */
export const MIN_TRIM_SECONDS = 0.05;
export const MAX_TITLE_LENGTH = 100;
export const MAX_LAYER_NAME_LENGTH = 100;
/** Most layers one jam can be saved with. */
export const MAX_LAYERS_PER_JAM = 30;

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

/** Where a jam's cover picture is stored, as handed out by the API's cover upload route. */
export const coverKeySchema = z
  .string()
  .regex(/^covers\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/);

const titleSchema = z.string().trim().min(1).max(MAX_TITLE_LENGTH);
const layerNameSchema = z.string().trim().min(1).max(MAX_LAYER_NAME_LENGTH);

/** What the website sends to add a layer to a jam. */
export const createLayerRequestSchema = z.object({
  name: layerNameSchema,
  kind: layerKindSchema,
  mix: layerMixSchema,
  audioKey: audioKeySchema,
});
export type CreateLayerRequest = z.infer<typeof createLayerRequestSchema>;

/** A new jam with all its layers, in mix order, saved all or nothing. */
export const createJamRequestSchema = z.object({
  title: titleSchema,
  timing: loopTimingSchema,
  audioKey: audioKeySchema,
  layers: z.array(createLayerRequestSchema).max(MAX_LAYERS_PER_JAM),
  /** A cover picture uploaded through the cover upload route, if the jam has one. */
  coverKey: coverKeySchema.optional(),
});
export type CreateJamRequest = z.infer<typeof createJamRequestSchema>;

/**
 * pending: added by someone other than the jam's owner, waiting for the owner.
 * approved: part of the mix everyone hears. declined: turned down by the owner.
 */
export const layerStatusSchema = z.enum(["pending", "approved", "declined"]);
export type LayerStatus = z.infer<typeof layerStatusSchema>;

export const MAX_DISPLAY_NAME_LENGTH = 50;

/**
 * What the Settings page sends to change the signed-in user's profile.
 * Only the display name can change; the name must already be trimmed.
 */
export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .min(1, "Enter a name")
      .max(MAX_DISPLAY_NAME_LENGTH, `Use at most ${MAX_DISPLAY_NAME_LENGTH} characters`)
      .refine((name) => name === name.trim(), "Remove spaces at the start and end"),
  })
  .strict();
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

/** A signed-in user, as shown next to the jams and layers they made. */
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type Person = z.infer<typeof personSchema>;

/**
 * A saved layer, as the API returns it. `audioUrl` is a short-lived link for
 * downloading its WAV audio. `flacUrl` links to the smaller, lossless FLAC
 * copy once the worker has made it, and is null until then.
 */
export const layerSchema = z.object({
  id: z.uuid(),
  jamId: z.uuid(),
  name: layerNameSchema,
  kind: layerKindSchema,
  mix: layerMixSchema,
  audioUrl: z.url(),
  flacUrl: z.url().nullable(),
  /** Measured loudness in LUFS, or null if not measured yet or silent. */
  loudnessLufs: z.number().nullable(),
  status: layerStatusSchema,
  author: personSchema,
  createdAt: z.iso.datetime(),
});
export type Layer = z.infer<typeof layerSchema>;

/**
 * A saved jam, as the API returns it. `layers` holds only what the viewer may
 * see: approved layers for everyone, pending ones for the owner, and the
 * viewer's own layers whatever their status.
 */
export const jamSchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  owner: personSchema,
  /** Listed on the Explore page. Otherwise only people with the link find it. */
  isPublic: z.boolean(),
  /** Hidden by a moderator. Then only its owner and moderators can open it. */
  isHidden: z.boolean(),
  timing: loopTimingSchema,
  audioUrl: z.url(),
  /** The loop's FLAC copy, like a layer's `flacUrl`. */
  flacUrl: z.url().nullable(),
  loudnessLufs: z.number().nullable(),
  /** The jam's square cover picture, or null when it has none. */
  coverUrl: z.url().nullable(),
  layers: z.array(layerSchema),
  createdAt: z.iso.datetime(),
});
export type Jam = z.infer<typeof jamSchema>;

/** Most jams the list route returns in one page. */
export const JAM_PAGE_SIZE = 20;

/** `cursor` is the `nextCursor` of the page before, to fetch the next one. */
export const pageQuerySchema = z.object({
  cursor: z.uuid().optional(),
});

/**
 * Which of the viewer's lists to fetch: `owner` for jams they started,
 * `contributor` for other people's jams they've added layers to.
 */
export const jamListQuerySchema = pageQuerySchema.extend({
  role: z.enum(["owner", "contributor"]),
});
export type JamListQuery = z.infer<typeof jamListQuerySchema>;

/**
 * Which jams a list shows: the viewer's two lists, everyone's public jams,
 * or the public jams of people the viewer follows.
 */
export type JamListKind = JamListQuery["role"] | "public" | "feed";

/**
 * One row in a list of jams. The counts depend on the list:
 * - owner: approvedLayers and pendingLayers count everyone's layers; the
 *   pending ones are waiting for the viewer.
 * - contributor: all three count only the viewer's own layers.
 * - public: only approvedLayers, which everyone can hear.
 */
export const jamSummarySchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  owner: personSchema,
  timing: loopTimingSchema,
  isPublic: z.boolean(),
  isHidden: z.boolean(),
  approvedLayers: z.int().min(0),
  pendingLayers: z.int().min(0),
  declinedLayers: z.int().min(0),
  /** The loop's waveform for a preview, from 0 to 1, or null until it's processed. */
  waveform: z.array(z.number().min(0).max(1)).nullable(),
  coverUrl: z.url().nullable(),
  createdAt: z.iso.datetime(),
});
export type JamSummary = z.infer<typeof jamSummarySchema>;

/** A page of jams, newest first. `nextCursor` is null on the last page. */
export const jamListSchema = z.object({
  jams: z.array(jamSummarySchema),
  nextCursor: z.uuid().nullable(),
});
export type JamList = z.infer<typeof jamListSchema>;

/** What the jam's owner sends to list or unlist a jam on the Explore page. */
export const updateJamRequestSchema = z.object({
  isPublic: z.boolean(),
});
export type UpdateJamRequest = z.infer<typeof updateJamRequestSchema>;

/** What the jam's owner sends to approve or decline a layer. */
export const reviewLayerRequestSchema = z.object({
  status: z.enum(["approved", "declined"]),
});
export type ReviewLayerRequest = z.infer<typeof reviewLayerRequestSchema>;

/** Checks a mix against its jam's loop length; returns the problem, if any. */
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

/**
 * Cover pictures are square JPEGs. The website crops and shrinks a picture
 * to COVER_SIZE pixels before uploading it, which comes to about 100–300 KB.
 */
export const COVER_SIZE = 800;
/** Largest cover picture the API hands out an upload link for, in bytes. */
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

/** What the website sends to get a link for uploading one cover picture. */
export const coverUploadRequestSchema = z.object({
  byteSize: z.int().min(1).max(MAX_COVER_BYTES),
});
export type CoverUploadRequest = z.infer<typeof coverUploadRequestSchema>;

/** Where the picture will be stored, and a short-lived link to PUT it to. */
export const coverUploadResponseSchema = z.object({
  coverKey: coverKeySchema,
  uploadUrl: z.url(),
});
export type CoverUploadResponse = z.infer<typeof coverUploadResponseSchema>;

/** What the jam's owner sends to set its cover picture, or null to remove it. */
export const setCoverRequestSchema = z.object({
  coverKey: coverKeySchema.nullable(),
});
export type SetCoverRequest = z.infer<typeof setCoverRequestSchema>;

/** Whether the viewer follows someone, and how many people do. */
export const followStatusSchema = z.object({
  following: z.boolean(),
  followers: z.int().min(0),
});
export type FollowStatus = z.infer<typeof followStatusSchema>;

/** The API's answer when a request can't be done. */
export const errorResponseSchema = z.object({
  error: z.string(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** The signed-in user, with what they're allowed to do. */
export const meSchema = personSchema.extend({
  isAdmin: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;

export const MAX_REPORT_DETAILS_LENGTH = 500;

export const reportReasonSchema = z.enum(["spam", "offensive", "copyright", "other"]);
export type ReportReason = z.infer<typeof reportReasonSchema>;

/** What someone sends to flag a jam for moderators. */
export const createReportRequestSchema = z.object({
  reason: reportReasonSchema,
  details: z.string().trim().max(MAX_REPORT_DETAILS_LENGTH).optional(),
});
export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;

/** One report, as moderators see it. */
export const reportSchema = z.object({
  id: z.uuid(),
  reason: reportReasonSchema,
  details: z.string().nullable(),
  reporter: personSchema,
  createdAt: z.iso.datetime(),
});
export type Report = z.infer<typeof reportSchema>;

/** A jam with open reports, for the moderation page. */
export const reportedJamSchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  owner: personSchema,
  isPublic: z.boolean(),
  isHidden: z.boolean(),
  reports: z.array(reportSchema),
});
export type ReportedJam = z.infer<typeof reportedJamSchema>;

export const reportedJamListSchema = z.object({
  jams: z.array(reportedJamSchema),
});
export type ReportedJamList = z.infer<typeof reportedJamListSchema>;

/** A jam a moderator hid, for putting it back from the moderation page. */
export const hiddenJamSchema = z.object({
  id: z.uuid(),
  title: titleSchema,
  owner: personSchema,
  hiddenAt: z.iso.datetime(),
});
export type HiddenJam = z.infer<typeof hiddenJamSchema>;

export const hiddenJamListSchema = z.object({
  jams: z.array(hiddenJamSchema),
});
export type HiddenJamList = z.infer<typeof hiddenJamListSchema>;

/**
 * What a moderator does with a reported jam. hide: take it down and close
 * its reports. dismiss: close the reports and leave it up. unhide: put a
 * hidden jam back.
 */
export const moderateJamRequestSchema = z.object({
  action: z.enum(["hide", "dismiss", "unhide"]),
});
export type ModerateJamRequest = z.infer<typeof moderateJamRequestSchema>;
