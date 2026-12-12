// Lists of jams, newest first, a page at a time. Pass a page's `nextCursor`
// as `cursor` to get the next page.
//
//   GET /jams                          everyone's public jams (the Explore page),
//                                      with optional search and filters
//   GET /me/jams?role=owner            jams the signed-in user started
//   GET /me/jams?role=contributor      other people's jams they added layers to
//   GET /feed                          public jams of people the signed-in user follows
import {
  errorResponseSchema,
  exploreQuerySchema,
  POSTED_WITHIN_DAYS,
  JAM_PAGE_SIZE,
  jamListQuerySchema,
  jamListSchema,
  pageQuerySchema,
} from "@jamclef/shared";
import type { JamList, JamListKind, JamSearch, JamSummary } from "@jamclef/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireViewer } from "../auth";
import { toBeatUnit } from "../beatUnit";
import type { AppDeps } from "../app";
import type { Db } from "../db";
import type { Prisma } from "../generated/prisma/client";
import type { AudioStore } from "../storage";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The Explore page's search as a database filter. "contains, ignoring case"
 * becomes ILIKE '%text%', which the pg_trgm indexes on Jam.title and
 * User.name speed up once the text is 3 letters or more.
 */
export function searchFilter(
  { q, bpmMin, bpmMax, beatsPerBar, beatUnit, postedWithin }: JamSearch,
  now = new Date(),
): Prisma.JamWhereInput {
  const where: Prisma.JamWhereInput = {};
  if (q) {
    // In ILIKE, % means "any text" and _ "any letter". Prisma doesn't escape
    // them, so a search for "%" would match every jam.
    const escaped = q.replace(/[\\%_]/g, "\\$&");
    const text = { contains: escaped, mode: "insensitive" as const };
    where.OR = [{ title: text }, { owner: { name: text } }];
  }
  if (bpmMin !== undefined || bpmMax !== undefined) where.bpm = { gte: bpmMin, lte: bpmMax };
  if (beatsPerBar !== undefined) where.beatsPerBar = beatsPerBar;
  if (beatUnit !== undefined) where.beatUnit = beatUnit;
  if (postedWithin !== undefined) {
    const days = POSTED_WITHIN_DAYS[postedWithin];
    where.createdAt = { gte: new Date(now.getTime() - days * DAY_MS) };
  }
  return where;
}

/** Newest first. The id breaks ties between jams saved at the same moment. */
const NEWEST_FIRST = [{ createdAt: "desc" as const }, { id: "desc" as const }];

/**
 * One page of the jams matching `where`, with layer counts. For a
 * contributor's list, only the viewer's own layers are counted.
 */
async function jamPage(
  db: Db,
  audio: AudioStore,
  where: Prisma.JamWhereInput,
  kind: JamListKind,
  viewerId: string | null,
  cursor: string | undefined,
): Promise<JamList> {
  // Cursor paging: start just after the last jam of the previous page.
  // Unlike skipping N rows, this stays fast deep into the list and doesn't
  // repeat or miss jams when new ones are saved meanwhile. One extra row is
  // fetched to tell whether another page exists.
  const rows = await db.jam.findMany({
    where,
    orderBy: NEWEST_FIRST,
    take: JAM_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      owner: { select: { id: true, name: true } },
      audio: { select: { peaks: true } },
    },
  });
  const page = rows.slice(0, JAM_PAGE_SIZE);
  const hasMore = rows.length > JAM_PAGE_SIZE;

  // Layer counts for the whole page in one query, not one per jam.
  const counts = await db.layer.groupBy({
    by: ["jamId", "status"],
    where: {
      jamId: { in: page.map((jam) => jam.id) },
      ...(kind === "contributor" && viewerId ? { authorId: viewerId } : {}),
    },
    _count: { _all: true },
  });
  const countOf = (jamId: string, status: string) =>
    counts.find((row) => row.jamId === jamId && row.status === status)?._count._all ?? 0;

  // Download links are signed on this server, with no request to storage.
  const coverUrls = await Promise.all(
    page.map((row) => (row.coverKey ? audio.downloadUrl(row.coverKey) : null)),
  );

  const jams = page.map((row, i): JamSummary => ({
    id: row.id,
    title: row.title,
    owner: row.owner,
    timing: {
      bpm: row.bpm,
      beatsPerBar: row.beatsPerBar,
      beatUnit: toBeatUnit(row.beatUnit),
      bars: row.bars,
    },
    access: row.access,
    isHidden: row.hiddenAt !== null,
    approvedLayers: countOf(row.id, "approved"),
    // Only owners see everyone's pending layers, and only contributors
    // see their own declined ones.
    pendingLayers: kind === "owner" || kind === "contributor" ? countOf(row.id, "pending") : 0,
    declinedLayers: kind === "contributor" ? countOf(row.id, "declined") : 0,
    waveform: row.audio.peaks.length > 0 ? row.audio.peaks : null,
    coverUrl: coverUrls[i] ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
  return { jams, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
}

export function jamListRoutes({ db, auth, audio }: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/jams",
      { schema: { querystring: exploreQuerySchema, response: { 200: jamListSchema } } },
      async (request) => {
        const { cursor, ...search } = request.query;
        const where: Prisma.JamWhereInput = {
          access: "public",
          hiddenAt: null,
          ...searchFilter(search),
        };
        return jamPage(db, audio, where, "public", null, cursor);
      },
    );

    // Built when it's read: one query finds the newest public jams whose
    // owner the viewer follows. The alternative, copying each new jam into
    // every follower's feed when it's saved, makes reading cheaper but saving
    // slow for people with many followers. At this size, reading wins.
    app.get(
      "/feed",
      {
        schema: {
          querystring: pageQuerySchema,
          response: { 200: jamListSchema, 401: errorResponseSchema },
        },
      },
      async (request) => {
        const viewer = await requireViewer(auth, request);
        const where: Prisma.JamWhereInput = {
          access: "public",
          hiddenAt: null,
          owner: { followers: { some: { followerId: viewer.id } } },
        };
        return jamPage(db, audio, where, "feed", viewer.id, request.query.cursor);
      },
    );

    app.get(
      "/me/jams",
      {
        schema: {
          querystring: jamListQuerySchema,
          response: { 200: jamListSchema, 401: errorResponseSchema },
        },
      },
      async (request) => {
        const viewer = await requireViewer(auth, request);
        const { role, cursor } = request.query;
        const addedTo = { members: { some: { email: viewer.email } } };
        const where: Prisma.JamWhereInput =
          role === "owner"
            ? { ownerId: viewer.id }
            : role === "shared"
              ? { ownerId: { not: viewer.id }, hiddenAt: null, ...addedTo }
              : {
                  ownerId: { not: viewer.id },
                  hiddenAt: null,
                  layers: { some: { authorId: viewer.id } },
                  // A private jam drops off once the owner removes them.
                  OR: [{ access: { not: "private" } }, addedTo],
                };
        return jamPage(db, audio, where, role, viewer.id, cursor);
      },
    );
  };
}
