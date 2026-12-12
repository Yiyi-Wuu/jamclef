// Routes for saving and loading jams.
//
//   POST  /audio-uploads                  a link for uploading one WAV file
//   POST  /cover-uploads                  a link for uploading one cover picture
//   POST  /jams                           save a new jam with all its layers, all or nothing
//   POST  /jams/:id/layers                add one layer to the end of a jam
//   PATCH /jams/:id                       the owner changes who can open the jam
//   PUT   /jams/:id/cover                 the owner sets or removes the cover picture
//   PATCH /jams/:id/layers/:layerId       the owner approves or declines a layer
//   PUT   /jams/:id/layers/:layerId/name  the layer's author or the jam's owner renames it
//   GET   /jams/:id                       load a jam with the layers the viewer may see
//   POST  /jams/:id/reports               flag a jam for moderators
//
// Who may open a jam or add to it is decided in access.ts. A jam someone
// can't open acts as if it doesn't exist (404), so its link reveals nothing.
//
// Saving needs a signed-in user; loading doesn't, so links to public and
// link-only jams work for anyone.
// Each saved audio file also gets an AudioFile row and a job for the worker,
// which makes a smaller FLAC copy (see audioJobs.ts).
// Each route lists its schemas, so Fastify rejects bad requests with a 400
// before the handler runs. Handlers send `{ error }` for other problems.
import {
  audioUploadRequestSchema,
  audioUploadResponseSchema,
  coverUploadRequestSchema,
  coverUploadResponseSchema,
  createJamRequestSchema,
  createLayerRequestSchema,
  createReportRequestSchema,
  errorResponseSchema,
  jamSchema,
  layerSchema,
  loopSeconds,
  mixProblem,
  renameLayerRequestSchema,
  reviewLayerRequestSchema,
  setCoverRequestSchema,
  updateJamRequestSchema,
} from "@jamclef/shared";
import type { Jam, Layer, Person } from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { canAddLayers, roleIn } from "../access";
import { toBeatUnit } from "../beatUnit";
import { requireViewer, viewerOf } from "../auth";
import { RATE_LIMITS } from "../rateLimits";
import type { AppDeps } from "../app";
import type { AudioJobs } from "../audioJobs";
import type {
  AudioFile,
  Jam as JamRow,
  Layer as LayerRow,
  Prisma,
} from "../generated/prisma/client";
import type { AudioStore } from "../storage";

const jamParamsSchema = z.object({ id: z.uuid() });
const layerParamsSchema = z.object({ id: z.uuid(), layerId: z.uuid() });

const SAVE_LIMIT = { rateLimit: { max: RATE_LIMITS.savesPerMinute, timeWindow: "1 minute" } };

/** Mix order. Layers with the same position are sorted oldest first. */
const LAYER_ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];

/** The name and id of whoever made a jam or layer. */
const PERSON = { select: { id: true, name: true } };

/** What toLayer and toJam need to know about an audio file. */
const AUDIO = { select: { status: true, flacKey: true, loudnessLufs: true } };

/** A layer row with what toLayer needs. */
const LAYER_INCLUDE = { author: PERSON, audio: AUDIO };

/** Every JPEG file starts with these bytes. */
const JPEG_START = [0xff, 0xd8, 0xff];

const COVER_PROBLEM = "The cover picture hasn't been uploaded, or isn't a JPEG.";

/** Whether the file at `key` arrived and starts like a JPEG picture. */
export async function isUploadedJpeg(audio: AudioStore, key: string): Promise<boolean> {
  const start = await audio.readStart(key, JPEG_START.length);
  return start !== null && JPEG_START.every((byte, i) => start[i] === byte);
}

/** Rows for audio files the database hasn't seen yet. Run inside the save's transaction. */
async function recordAudioFiles(tx: Prisma.TransactionClient, keys: string[]): Promise<void> {
  await tx.audioFile.createMany({ data: keys.map((key) => ({ key })), skipDuplicates: true });
}

/**
 * Asks the worker to process the files. A failure here is logged, not
 * returned: the save already succeeded, and the worker's sweep will find the
 * waiting files later.
 */
async function queueAudio(
  jobs: AudioJobs,
  keys: string[],
  log: { error: (obj: object, msg: string) => void },
): Promise<void> {
  try {
    await jobs.enqueue(keys);
  } catch (error) {
    log.error({ err: error, keys }, "couldn't queue audio processing; the sweep will retry");
  }
}

/**
 * Which layers someone may see: approved layers for everyone, pending ones
 * for the jam's owner, and their own layers whatever their status.
 */
function visibleTo(viewerId: string | null): Prisma.LayerWhereInput {
  if (!viewerId) return { status: "approved" };
  return {
    OR: [
      { status: "approved" },
      { status: "pending", jam: { ownerId: viewerId } },
      { authorId: viewerId },
    ],
  };
}

export function jamRoutes({ db, audio, auth, jobs }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/audio-uploads",
      {
        config: { rateLimit: { max: RATE_LIMITS.uploadLinksPerMinute, timeWindow: "1 minute" } },
        schema: {
          body: audioUploadRequestSchema,
          response: { 201: audioUploadResponseSchema, 401: errorResponseSchema },
        },
      },
      async (request, reply) => {
        await requireViewer(auth, request);
        const audioKey = audio.newKey();
        const uploadUrl = await audio.uploadUrl(audioKey, request.body.byteSize);
        return reply.code(201).send({ audioKey, uploadUrl });
      },
    );

    app.post(
      "/cover-uploads",
      {
        config: { rateLimit: { max: RATE_LIMITS.uploadLinksPerMinute, timeWindow: "1 minute" } },
        schema: {
          body: coverUploadRequestSchema,
          response: { 201: coverUploadResponseSchema, 401: errorResponseSchema },
        },
      },
      async (request, reply) => {
        await requireViewer(auth, request);
        const coverKey = audio.newCoverKey();
        const uploadUrl = await audio.coverUploadUrl(coverKey, request.body.byteSize);
        return reply.code(201).send({ coverKey, uploadUrl });
      },
    );

    app.post(
      "/jams",
      {
        config: SAVE_LIMIT,
        schema: {
          body: createJamRequestSchema,
          response: { 201: jamSchema, 400: errorResponseSchema, 401: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const { title, timing, audioKey, layers, coverKey } = request.body;
        if ((await audio.size(audioKey)) === null) {
          return reply.code(400).send({ error: "The loop's audio hasn't been uploaded." });
        }
        if (coverKey && !(await isUploadedJpeg(audio, coverKey))) {
          return reply.code(400).send({ error: COVER_PROBLEM });
        }
        for (const layer of layers) {
          const problem = mixProblem(layer.mix, loopSeconds(timing));
          if (problem) return reply.code(400).send({ error: `${layer.name}: ${problem}` });
          if ((await audio.size(layer.audioKey)) === null) {
            return reply.code(400).send({ error: `${layer.name}: audio hasn't been uploaded.` });
          }
        }
        // One transaction saves the audio file rows, the jam and its layers.
        // The owner's own layers join the mix straight away.
        const keys = [audioKey, ...layers.map((layer) => layer.audioKey)];
        const row = await db.$transaction(async (tx) => {
          await recordAudioFiles(tx, keys);
          return tx.jam.create({
            data: {
              title,
              ...timing,
              audioKey,
              coverKey: coverKey ?? null,
              ownerId: viewer.id,
              layers: {
                create: layers.map(({ name, kind, audioKey, mix }, position) => ({
                  name,
                  kind,
                  audioKey,
                  position,
                  authorId: viewer.id,
                  status: "approved" as const,
                  ...mix,
                })),
              },
            },
            include: {
              owner: PERSON,
              audio: AUDIO,
              layers: { orderBy: LAYER_ORDER, include: LAYER_INCLUDE },
            },
          });
        });
        await queueAudio(jobs, keys, request.log);
        return reply.code(201).send(await toJam(row, audio, true));
      },
    );

    app.post(
      "/jams/:id/layers",
      {
        config: SAVE_LIMIT,
        schema: {
          params: jamParamsSchema,
          body: createLayerRequestSchema,
          response: {
            201: layerSchema,
            400: errorResponseSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jam = await db.jam.findUnique({
          where: { id: request.params.id },
        });
        const role = jam ? await roleIn(db, jam, viewer) : "none";
        if (!jam || role === "none") return reply.code(404).send({ error: "Jam not found." });
        if (!canAddLayers(role)) {
          return reply
            .code(403)
            .send({ error: "The owner has let you listen to this jam, but not add layers." });
        }
        const { name, kind, mix, audioKey } = request.body;
        const problem = mixProblem(
          mix,
          loopSeconds({ ...jam, beatUnit: toBeatUnit(jam.beatUnit) }),
        );
        if (problem) return reply.code(400).send({ error: problem });

        if ((await audio.size(audioKey)) === null) {
          return reply.code(400).send({ error: "The layer's audio hasn't been uploaded." });
        }

        // Counts pending and declined layers too, so positions never repeat.
        const position = await db.layer.count({ where: { jamId: jam.id } });
        const row = await db.$transaction(async (tx) => {
          await recordAudioFiles(tx, [audioKey]);
          return tx.layer.create({
            data: {
              jamId: jam.id,
              name,
              kind,
              audioKey,
              position,
              authorId: viewer.id,
              status: viewer.id === jam.ownerId ? "approved" : "pending",
              ...mix,
            },
            include: LAYER_INCLUDE,
          });
        });
        await queueAudio(jobs, [audioKey], request.log);
        return reply.code(201).send(await toLayer(row, audio));
      },
    );

    app.patch(
      "/jams/:id",
      {
        schema: {
          params: jamParamsSchema,
          body: updateJamRequestSchema,
          response: {
            200: jamSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jam = await db.jam.findUnique({ where: { id: request.params.id } });
        if (!jam) return reply.code(404).send({ error: "Jam not found." });
        if (jam.ownerId !== viewer.id) {
          return reply.code(403).send({ error: "Only the jam's owner can change it." });
        }
        const row = await db.jam.update({
          where: { id: jam.id },
          data: { access: request.body.access },
          include: {
            owner: PERSON,
            audio: AUDIO,
            layers: {
              where: visibleTo(viewer.id),
              orderBy: LAYER_ORDER,
              include: LAYER_INCLUDE,
            },
          },
        });
        return reply.send(await toJam(row, audio, true));
      },
    );

    // The website shrinks the picture to a small square JPEG first. Storage
    // only accepts the size and type signed into the upload link, and this
    // checks the file's first bytes, so a file that isn't a JPEG is refused.
    // A replaced or removed picture is left unused, and the worker's
    // cleanup deletes it.
    app.put(
      "/jams/:id/cover",
      {
        config: SAVE_LIMIT,
        schema: {
          params: jamParamsSchema,
          body: setCoverRequestSchema,
          response: {
            200: jamSchema,
            400: errorResponseSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jam = await db.jam.findUnique({ where: { id: request.params.id } });
        if (!jam) return reply.code(404).send({ error: "Jam not found." });
        if (jam.ownerId !== viewer.id) {
          return reply.code(403).send({ error: "Only the jam's owner can change it." });
        }
        const { coverKey } = request.body;
        if (coverKey && !(await isUploadedJpeg(audio, coverKey))) {
          return reply.code(400).send({ error: COVER_PROBLEM });
        }
        const row = await db.jam.update({
          where: { id: jam.id },
          data: { coverKey },
          include: {
            owner: PERSON,
            audio: AUDIO,
            layers: {
              where: visibleTo(viewer.id),
              orderBy: LAYER_ORDER,
              include: LAYER_INCLUDE,
            },
          },
        });
        return reply.send(await toJam(row, audio, true));
      },
    );

    app.patch(
      "/jams/:id/layers/:layerId",
      {
        schema: {
          params: layerParamsSchema,
          body: reviewLayerRequestSchema,
          response: {
            200: layerSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const layer = await db.layer.findFirst({
          where: { id: request.params.layerId, jamId: request.params.id },
          include: { jam: { select: { ownerId: true } } },
        });
        if (!layer) return reply.code(404).send({ error: "Layer not found." });
        if (layer.jam.ownerId !== viewer.id) {
          return reply.code(403).send({ error: "Only the jam's owner can approve layers." });
        }
        const row = await db.layer.update({
          where: { id: layer.id },
          data: { status: request.body.status },
          include: LAYER_INCLUDE,
        });
        return reply.send(await toLayer(row, audio));
      },
    );

    app.put(
      "/jams/:id/layers/:layerId/name",
      {
        config: SAVE_LIMIT,
        schema: {
          params: layerParamsSchema,
          body: renameLayerRequestSchema,
          response: {
            200: layerSchema,
            400: errorResponseSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const layer = await db.layer.findFirst({
          where: { id: request.params.layerId, jamId: request.params.id },
          include: { jam: true },
        });
        // Someone who can't open the jam can't learn its layers exist either.
        if (!layer || (await roleIn(db, layer.jam, viewer)) === "none") {
          return reply.code(404).send({ error: "Layer not found." });
        }
        if (layer.authorId !== viewer.id && layer.jam.ownerId !== viewer.id) {
          return reply.code(403).send({
            error: "Only the person who made the layer or the jam's owner can rename it.",
          });
        }
        const row = await db.layer.update({
          where: { id: layer.id },
          data: { name: request.body.name },
          include: LAYER_INCLUDE,
        });
        return reply.send(await toLayer(row, audio));
      },
    );

    app.get(
      "/jams/:id",
      {
        schema: {
          params: jamParamsSchema,
          response: { 200: jamSchema, 404: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const viewer = await viewerOf(auth, request);
        const row = await db.jam.findUnique({
          where: { id: request.params.id },
          include: {
            owner: PERSON,
            audio: AUDIO,
            layers: {
              where: visibleTo(viewer?.id ?? null),
              orderBy: LAYER_ORDER,
              include: LAYER_INCLUDE,
            },
          },
        });
        const role = row ? await roleIn(db, row, viewer) : "none";
        if (!row || role === "none") return reply.code(404).send({ error: "Jam not found." });
        return reply.send(await toJam(row, audio, canAddLayers(role)));
      },
    );

    app.post(
      "/jams/:id/reports",
      {
        config: SAVE_LIMIT,
        schema: {
          params: jamParamsSchema,
          body: createReportRequestSchema,
          response: {
            204: z.null(),
            400: errorResponseSchema,
            401: errorResponseSchema,
            404: errorResponseSchema,
            409: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jam = await db.jam.findUnique({ where: { id: request.params.id } });
        if (!jam || jam.hiddenAt || (await roleIn(db, jam, viewer)) === "none") {
          return reply.code(404).send({ error: "Jam not found." });
        }
        if (jam.ownerId === viewer.id) {
          return reply.code(400).send({ error: "You can't report your own jam." });
        }
        const { reason, details } = request.body;
        // Checked before saving; the unique index on (jam, reporter) also
        // stops two reports that arrive at the same moment.
        const existing = await db.report.findUnique({
          where: { jamId_reporterId: { jamId: jam.id, reporterId: viewer.id } },
        });
        if (existing) return reply.code(409).send({ error: "You've already reported this jam." });
        await db.report.create({
          data: { jamId: jam.id, reporterId: viewer.id, reason, details: details || null },
        });
        return reply.code(204).send(null);
      },
    );
  };
}

type AudioInfo = Pick<AudioFile, "status" | "flacKey" | "loudnessLufs">;
type LayerWithAuthor = LayerRow & { author: Person; audio: AudioInfo };

/** The FLAC copy's link once the worker has made it, otherwise null. */
async function flacUrlOf(info: AudioInfo, audio: AudioStore): Promise<string | null> {
  return info.status === "ready" && info.flacKey ? audio.downloadUrl(info.flacKey) : null;
}

/** Turns a database row into the API's layer shape, with a download link. */
export async function toLayer(row: LayerWithAuthor, audio: AudioStore): Promise<Layer> {
  return {
    id: row.id,
    jamId: row.jamId,
    name: row.name,
    kind: row.kind,
    mix: {
      volume: row.volume,
      muted: row.muted,
      offset: row.offset,
      trimStart: row.trimStart,
      trimEnd: row.trimEnd,
      audioStart: row.audioStart,
    },
    audioUrl: await audio.downloadUrl(row.audioKey),
    flacUrl: await flacUrlOf(row.audio, audio),
    loudnessLufs: row.audio.loudnessLufs,
    status: row.status,
    author: row.author,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Turns a jam row and its layer rows into the API's jam shape.
 * `addLayers` says whether the viewer may add layers.
 */
export async function toJam(
  row: JamRow & { owner: Person; audio: AudioInfo; layers: LayerWithAuthor[] },
  audio: AudioStore,
  addLayers: boolean,
): Promise<Jam> {
  return {
    id: row.id,
    title: row.title,
    owner: row.owner,
    access: row.access,
    isHidden: row.hiddenAt !== null,
    canAddLayers: addLayers,
    timing: {
      bpm: row.bpm,
      beatsPerBar: row.beatsPerBar,
      beatUnit: toBeatUnit(row.beatUnit),
      bars: row.bars,
    },
    audioUrl: await audio.downloadUrl(row.audioKey),
    flacUrl: await flacUrlOf(row.audio, audio),
    loudnessLufs: row.audio.loudnessLufs,
    coverUrl: row.coverKey ? await audio.downloadUrl(row.coverKey) : null,
    layers: await Promise.all(row.layers.map((layer) => toLayer(layer, audio))),
    createdAt: row.createdAt.toISOString(),
  };
}
