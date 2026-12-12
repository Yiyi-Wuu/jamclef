// The signed-in user's own details, and the moderators' tools.
//
//   GET    /me                        who's signed in, and whether they moderate
//   DELETE /me                        delete the signed-in user's account and everything they made
//   PUT    /me/avatar                 set or remove the signed-in user's profile picture
//   GET    /admin/reports             jams with open reports, most reported first
//   GET    /admin/hidden-jams         hidden jams, most recently hidden first
//   POST   /admin/jams/:id/moderate   hide, dismiss or unhide a jam
import {
  errorResponseSchema,
  hiddenJamListSchema,
  meSchema,
  moderateJamRequestSchema,
  reportedJamListSchema,
  setAvatarRequestSchema,
} from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { isAdmin, requireAdmin, requireViewer } from "../auth";
import { RATE_LIMITS } from "../rateLimits";
import type { AppDeps } from "../app";
import type { Db } from "../db";
import type { AudioStore } from "../storage";
import { isUploadedJpeg } from "./jams";

/** Most reported jams the moderation page shows at once. */
const REPORTED_JAMS_SHOWN = 50;
/** Most hidden jams the moderation page shows at once. */
const HIDDEN_JAMS_SHOWN = 50;

const PERSON = { select: { id: true, name: true } };

/** The user's uploaded picture, else their Google photo, else null. */
async function photoOf(
  db: Db,
  audio: AudioStore,
  userId: string,
): Promise<{ photoUrl: string | null; hasUploadedPhoto: boolean }> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { avatarKey: true, image: true },
  });
  if (user?.avatarKey) {
    return { photoUrl: await audio.downloadUrl(user.avatarKey), hasUploadedPhoto: true };
  }
  return { photoUrl: user?.image ?? null, hasUploadedPhoto: false };
}

export function moderationRoutes({ db, auth, audio }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/me",
      { schema: { response: { 200: meSchema, 401: errorResponseSchema } } },
      async (request) => {
        const viewer = await requireViewer(auth, request);
        return {
          id: viewer.id,
          name: viewer.name,
          isAdmin: await isAdmin(db, viewer),
          ...(await photoOf(db, audio, viewer.id)),
        };
      },
    );

    // Uses the same upload as jam covers (POST /cover-uploads): a small
    // square JPEG made in the browser. A replaced picture is left unused, and
    // the worker's cleanup deletes it.
    app.put(
      "/me/avatar",
      {
        config: { rateLimit: { max: RATE_LIMITS.savesPerMinute, timeWindow: "1 minute" } },
        schema: {
          body: setAvatarRequestSchema,
          response: { 200: meSchema, 400: errorResponseSchema, 401: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const { avatarKey } = request.body;
        if (avatarKey && !(await isUploadedJpeg(audio, avatarKey))) {
          return reply
            .code(400)
            .send({ error: "The picture hasn't been uploaded, or isn't a JPEG." });
        }
        await db.user.update({ where: { id: viewer.id }, data: { avatarKey } });
        return {
          id: viewer.id,
          name: viewer.name,
          isAdmin: await isAdmin(db, viewer),
          ...(await photoOf(db, audio, viewer.id)),
        };
      },
    );

    // Deleting the user row deletes everything linked to it in the same
    // statement (onDelete: Cascade in schema.prisma): their jams with every
    // layer on them, the layers they added to other people's jams, their
    // reports, sessions and Google link. Their audio files are then unused,
    // so the worker's cleanup deletes them from storage within a day.
    app.delete(
      "/me",
      { schema: { response: { 204: z.null(), 401: errorResponseSchema } } },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        await db.user.delete({ where: { id: viewer.id } });
        return reply.code(204).send(null);
      },
    );

    app.get(
      "/admin/reports",
      {
        schema: {
          response: {
            200: reportedJamListSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
          },
        },
      },
      async (request) => {
        await requireAdmin(auth, db, request);
        const rows = await db.jam.findMany({
          where: { reports: { some: { status: "open" } } },
          // The jams with the most open reports come first.
          orderBy: { reports: { _count: "desc" } },
          take: REPORTED_JAMS_SHOWN,
          include: {
            owner: PERSON,
            reports: {
              where: { status: "open" },
              orderBy: { createdAt: "asc" },
              include: { reporter: PERSON },
            },
          },
        });
        return {
          jams: rows.map((row) => ({
            id: row.id,
            title: row.title,
            owner: row.owner,
            access: row.access,
            isHidden: row.hiddenAt !== null,
            reports: row.reports.map((report) => ({
              id: report.id,
              reason: report.reason,
              details: report.details,
              reporter: report.reporter,
              createdAt: report.createdAt.toISOString(),
            })),
          })),
        };
      },
    );

    // Hiding a jam closes its reports, so it leaves the list above. This is
    // where a moderator finds it again to put it back.
    app.get(
      "/admin/hidden-jams",
      {
        schema: {
          response: {
            200: hiddenJamListSchema,
            401: errorResponseSchema,
            403: errorResponseSchema,
          },
        },
      },
      async (request) => {
        await requireAdmin(auth, db, request);
        const rows = await db.jam.findMany({
          where: { hiddenAt: { not: null } },
          orderBy: { hiddenAt: "desc" },
          take: HIDDEN_JAMS_SHOWN,
          select: { id: true, title: true, hiddenAt: true, owner: PERSON },
        });
        return {
          jams: rows.map((row) => ({
            id: row.id,
            title: row.title,
            owner: row.owner,
            // The filter above means hiddenAt is always set here.
            hiddenAt: (row.hiddenAt ?? new Date()).toISOString(),
          })),
        };
      },
    );

    app.post(
      "/admin/jams/:id/moderate",
      {
        schema: {
          params: z.object({ id: z.uuid() }),
          body: moderateJamRequestSchema,
          response: {
            204: z.null(),
            401: errorResponseSchema,
            403: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        await requireAdmin(auth, db, request);
        const jam = await db.jam.findUnique({ where: { id: request.params.id } });
        if (!jam) return reply.code(404).send({ error: "Jam not found." });
        const openReports = { jamId: jam.id, status: "open" as const };

        // The jam and its reports change together, or not at all.
        switch (request.body.action) {
          case "hide":
            await db.$transaction([
              db.jam.update({ where: { id: jam.id }, data: { hiddenAt: new Date() } }),
              db.report.updateMany({ where: openReports, data: { status: "actioned" } }),
            ]);
            break;
          case "dismiss":
            await db.report.updateMany({ where: openReports, data: { status: "dismissed" } });
            break;
          case "unhide":
            await db.jam.update({ where: { id: jam.id }, data: { hiddenAt: null } });
            break;
        }
        return reply.code(204).send(null);
      },
    );
  };
}
