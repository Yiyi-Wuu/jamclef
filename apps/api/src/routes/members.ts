// The people a jam's owner shares it with, like a Google Doc's sharing box.
//
//   GET    /jams/:id/members   the people added, oldest first
//   PUT    /jams/:id/members   add someone by email, or change their role
//   DELETE /jams/:id/members   remove someone (the email is in the body)
//
// Only the owner can use these. People are added by email, and nothing tells
// the owner whether that email belongs to a JamClef account, so typing
// addresses can't be used to find out who uses JamClef. Nobody is emailed:
// the owner sends the jam's link themselves.
//
// The email is sent in the body rather than the address, even for DELETE,
// so it doesn't end up in server and proxy logs.
import {
  addMemberRequestSchema,
  errorResponseSchema,
  jamMemberListSchema,
  MAX_JAM_MEMBERS,
} from "@jamclef/shared";
import type { JamMemberList } from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { requireViewer } from "../auth";
import type { Viewer } from "../auth";
import type { AppDeps } from "../app";
import type { Db } from "../db";
import { RATE_LIMITS } from "../rateLimits";

const jamParamsSchema = z.object({ id: z.uuid() });
const removeMemberSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
});

const SHARING_LIMIT = {
  rateLimit: { max: RATE_LIMITS.sharingPerMinute, timeWindow: "1 minute" },
};

const ERRORS = {
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

async function membersOf(db: Db, jamId: string): Promise<JamMemberList> {
  const rows = await db.jamMember.findMany({
    where: { jamId },
    orderBy: { createdAt: "asc" },
    select: { email: true, role: true },
  });
  return { members: rows };
}

/** Sends 404 or 403 and returns false unless `viewer` owns the jam. */
async function checkOwner(
  db: Db,
  jamId: string,
  viewer: Viewer,
  reply: FastifyReply,
): Promise<boolean> {
  const jam = await db.jam.findUnique({ where: { id: jamId }, select: { ownerId: true } });
  if (!jam) {
    await reply.code(404).send({ error: "Jam not found." });
    return false;
  }
  if (jam.ownerId !== viewer.id) {
    await reply.code(403).send({ error: "Only the jam's owner can share it." });
    return false;
  }
  return true;
}

export function memberRoutes({ db, auth }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/jams/:id/members",
      { schema: { params: jamParamsSchema, response: { 200: jamMemberListSchema, ...ERRORS } } },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        if (!(await checkOwner(db, request.params.id, viewer, reply))) return reply;
        return membersOf(db, request.params.id);
      },
    );

    app.put(
      "/jams/:id/members",
      {
        config: SHARING_LIMIT,
        schema: {
          params: jamParamsSchema,
          body: addMemberRequestSchema,
          response: { 200: jamMemberListSchema, 400: errorResponseSchema, ...ERRORS },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jamId = request.params.id;
        if (!(await checkOwner(db, jamId, viewer, reply))) return reply;
        const { email, role } = request.body;
        if (email === viewer.email) {
          return reply.code(400).send({ error: "That's you. You already own this jam." });
        }
        const key = { jamId_email: { jamId, email } };
        const existing = await db.jamMember.findUnique({ where: key });
        if (!existing && (await db.jamMember.count({ where: { jamId } })) >= MAX_JAM_MEMBERS) {
          return reply
            .code(400)
            .send({ error: `A jam can be shared with up to ${MAX_JAM_MEMBERS} people.` });
        }
        await db.jamMember.upsert({
          where: key,
          create: { jamId, email, role },
          update: { role },
        });
        return membersOf(db, jamId);
      },
    );

    app.delete(
      "/jams/:id/members",
      {
        config: SHARING_LIMIT,
        schema: {
          params: jamParamsSchema,
          body: removeMemberSchema,
          response: { 200: jamMemberListSchema, ...ERRORS },
        },
      },
      async (request, reply) => {
        const viewer = await requireViewer(auth, request);
        const jamId = request.params.id;
        if (!(await checkOwner(db, jamId, viewer, reply))) return reply;
        // Removing someone who isn't there is fine: the result is the same.
        await db.jamMember.deleteMany({ where: { jamId, email: request.body.email } });
        return membersOf(db, jamId);
      },
    );
  };
}
