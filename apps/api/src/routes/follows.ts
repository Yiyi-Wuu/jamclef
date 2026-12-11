// Following people, so their new public jams show up in your feed.
//
//   GET    /users/:id/follow   whether the viewer follows them, and their follower count
//   PUT    /users/:id/follow   follow them (doing it twice is fine)
//   DELETE /users/:id/follow   stop following them (also fine if not following)
//
// PUT and DELETE give the same result however many times they're sent, so a
// double click or a retried request can't leave things in a strange state.
import { errorResponseSchema, followStatusSchema } from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireViewer, viewerOf } from "../auth";
import type { AppDeps } from "../app";
import { RATE_LIMITS } from "../rateLimits";

// Better Auth makes user ids, so they're not UUIDs.
const userParamsSchema = z.object({ id: z.string().min(1).max(100) });

const FOLLOW_LIMIT = { rateLimit: { max: RATE_LIMITS.followsPerMinute, timeWindow: "1 minute" } };

export function followRoutes({ db, auth }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/users/:id/follow",
      {
        schema: {
          params: userParamsSchema,
          response: { 200: followStatusSchema, 404: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const viewer = await viewerOf(auth, request);
        const user = await db.user.findUnique({
          where: { id },
          select: { _count: { select: { followers: true } } },
        });
        if (!user) return reply.code(404).send({ error: "User not found." });
        const following = viewer
          ? (await db.follow.count({ where: { followerId: viewer.id, followeeId: id } })) > 0
          : false;
        return { following, followers: user._count.followers };
      },
    );

    app.put(
      "/users/:id/follow",
      {
        config: FOLLOW_LIMIT,
        schema: {
          params: userParamsSchema,
          response: {
            204: z.null(),
            400: errorResponseSchema,
            401: errorResponseSchema,
            404: errorResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const { id } = request.params;
        if (id === viewer.id) return reply.code(400).send({ error: "You can't follow yourself." });
        if (!(await db.user.findUnique({ where: { id }, select: { id: true } }))) {
          return reply.code(404).send({ error: "User not found." });
        }
        await db.follow.createMany({
          data: [{ followerId: viewer.id, followeeId: id }],
          skipDuplicates: true,
        });
        return reply.code(204).send(null);
      },
    );

    app.delete(
      "/users/:id/follow",
      {
        config: FOLLOW_LIMIT,
        schema: {
          params: userParamsSchema,
          response: { 204: z.null(), 401: errorResponseSchema },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        await db.follow.deleteMany({
          where: { followerId: viewer.id, followeeId: request.params.id },
        });
        return reply.code(204).send(null);
      },
    );
  };
}
