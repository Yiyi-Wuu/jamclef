// The signed-in user's own details, and the moderators' tools.
//
//   GET  /me                          who's signed in, and whether they moderate
//   GET  /admin/reports               jams with open reports, most reported first
//   POST /admin/jams/:id/moderate     hide, dismiss or unhide a jam
import {
  errorResponseSchema,
  meSchema,
  moderateJamRequestSchema,
  reportedJamListSchema,
} from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { isAdmin, requireAdmin, requireViewer } from "../auth";
import type { AppDeps } from "../app";

/** Most reported jams the moderation page shows at once. */
const REPORTED_JAMS_SHOWN = 50;

const PERSON = { select: { id: true, name: true } };

export function moderationRoutes({ db, auth }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/me",
      { schema: { response: { 200: meSchema, 401: errorResponseSchema } } },
      async (request) => {
        const viewer = await requireViewer(auth, request);
        return { ...viewer, isAdmin: await isAdmin(db, viewer) };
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
            isPublic: row.isPublic,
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
