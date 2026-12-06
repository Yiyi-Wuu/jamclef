// Routes for saving and loading jams.
//
//   POST /audio-uploads       a link for uploading one WAV file
//   POST /jams                save a new jam with all its layers, all or nothing
//   POST /jams/:id/layers     add one layer to the end of a jam
//   GET  /jams/:id            load a jam with all its layers
//
// Each route lists its schemas, so Fastify rejects bad requests with a 400
// before the handler runs. Handlers send `{ error }` for other problems.
import {
  audioUploadRequestSchema,
  audioUploadResponseSchema,
  createJamRequestSchema,
  createLayerRequestSchema,
  errorResponseSchema,
  jamSchema,
  layerSchema,
  loopSeconds,
  mixProblem,
} from "@jamclef/shared";
import type { Jam, Layer } from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { RATE_LIMITS } from "../rateLimits";
import type { AppDeps } from "../app";
import type { Jam as JamRow, Layer as LayerRow } from "../generated/prisma/client";
import type { AudioStore } from "../storage";

const jamParamsSchema = z.object({ id: z.uuid() });

/** Mix order. Layers with the same position are sorted oldest first. */
const LAYER_ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];

export function jamRoutes({ db, audio }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/audio-uploads",
      {
        config: { rateLimit: { max: RATE_LIMITS.uploadLinksPerMinute, timeWindow: "1 minute" } },
        schema: {
          body: audioUploadRequestSchema,
          response: { 201: audioUploadResponseSchema },
        },
      },
      async (request, reply) => {
        const audioKey = audio.newKey();
        const uploadUrl = await audio.uploadUrl(audioKey, request.body.byteSize);
        return reply.code(201).send({ audioKey, uploadUrl });
      },
    );

    app.post(
      "/jams",
      {
        config: { rateLimit: { max: RATE_LIMITS.savesPerMinute, timeWindow: "1 minute" } },
        schema: {
          body: createJamRequestSchema,
          response: { 201: jamSchema, 400: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const { title, timing, audioKey, layers } = request.body;
        if ((await audio.size(audioKey)) === null) {
          return reply.code(400).send({ error: "The loop's audio hasn't been uploaded." });
        }
        for (const layer of layers) {
          const problem = mixProblem(layer.mix, loopSeconds(timing));
          if (problem) return reply.code(400).send({ error: `${layer.name}: ${problem}` });
          if ((await audio.size(layer.audioKey)) === null) {
            return reply.code(400).send({ error: `${layer.name}: audio hasn't been uploaded.` });
          }
        }
        // A nested create saves the jam and its layers in one transaction.
        const row = await db.jam.create({
          data: {
            title,
            ...timing,
            audioKey,
            layers: {
              create: layers.map(({ name, kind, audioKey, mix }, position) => ({
                name,
                kind,
                audioKey,
                position,
                ...mix,
              })),
            },
          },
          include: { layers: { orderBy: LAYER_ORDER } },
        });
        return reply.code(201).send(await toJam(row, audio));
      },
    );

    app.post(
      "/jams/:id/layers",
      {
        schema: {
          params: jamParamsSchema,
          body: createLayerRequestSchema,
          response: { 201: layerSchema, 400: errorResponseSchema, 404: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const jam = await db.jam.findUnique({
          where: { id: request.params.id },
        });
        if (!jam) return reply.code(404).send({ error: "Jam not found." });
        const { name, kind, mix, audioKey } = request.body;
        const problem = mixProblem(mix, loopSeconds(jam));
        if (problem) return reply.code(400).send({ error: problem });

        if ((await audio.size(audioKey)) === null) {
          return reply.code(400).send({ error: "The layer's audio hasn't been uploaded." });
        }

        const position = await db.layer.count({ where: { jamId: jam.id } });
        const row = await db.layer.create({
          data: { jamId: jam.id, name, kind, audioKey, position, ...mix },
        });
        return reply.code(201).send(await toLayer(row, audio));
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
        const row = await db.jam.findUnique({
          where: { id: request.params.id },
          include: { layers: { orderBy: LAYER_ORDER } },
        });
        if (!row) return reply.code(404).send({ error: "Jam not found." });
        return reply.send(await toJam(row, audio));
      },
    );
  };
}

/** Turns a database row into the API's layer shape, with a download link. */
export async function toLayer(row: LayerRow, audio: AudioStore): Promise<Layer> {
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
    createdAt: row.createdAt.toISOString(),
  };
}

/** Turns a jam row and its layer rows into the API's jam shape. */
export async function toJam(row: JamRow & { layers: LayerRow[] }, audio: AudioStore): Promise<Jam> {
  return {
    id: row.id,
    title: row.title,
    timing: { bpm: row.bpm, beatsPerBar: row.beatsPerBar, bars: row.bars },
    audioUrl: await audio.downloadUrl(row.audioKey),
    layers: await Promise.all(row.layers.map((layer) => toLayer(layer, audio))),
    createdAt: row.createdAt.toISOString(),
  };
}
