// Reporting jams and the moderators' tools, against a real Postgres.
import { randomUUID } from "node:crypto";
import { jamListSchema, jamSchema, meSchema, reportedJamListSchema } from "@jamclef/shared";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import {
  audioFile,
  fakeAudioJobs,
  fakeAudioStore,
  resetDb,
  signedInUser,
  testAuth,
  testDb,
} from "../test/helpers";

const TIMING = { bpm: 120, beatsPerBar: 4, bars: 4 };

const db = testDb();
let app: ReturnType<typeof buildApp>;
let owner: Awaited<ReturnType<typeof signedInUser>>;
let visitor: Awaited<ReturnType<typeof signedInUser>>;
let moderator: Awaited<ReturnType<typeof signedInUser>>;

beforeEach(async () => {
  await resetDb(db);
  app = buildApp({
    db,
    audio: fakeAudioStore().store,
    auth: testAuth(db),
    jobs: fakeAudioJobs().jobs,
  });
  owner = await signedInUser(db, "Ada");
  visitor = await signedInUser(db, "Ben");
  moderator = await signedInUser(db, "Mo");
  await db.user.update({ where: { id: moderator.user.id }, data: { isAdmin: true } });
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

async function publicJam(title = "Groove") {
  const jam = await db.jam.create({
    data: {
      title,
      ownerId: owner.user.id,
      isPublic: true,
      audioKey: await audioFile(db),
      ...TIMING,
    },
  });
  return jam.id;
}

function report(jamId: string, cookie = visitor.cookie, body: object = { reason: "spam" }) {
  return app.inject({
    method: "POST",
    url: `/jams/${jamId}/reports`,
    headers: { cookie },
    payload: body,
  });
}

function moderate(jamId: string, action: string, cookie = moderator.cookie) {
  return app.inject({
    method: "POST",
    url: `/admin/jams/${jamId}/moderate`,
    headers: { cookie },
    payload: { action },
  });
}

function getJam(jamId: string, cookie?: string) {
  return app.inject({ method: "GET", url: `/jams/${jamId}`, headers: cookie ? { cookie } : {} });
}

async function reportedJams() {
  const res = await app.inject({
    method: "GET",
    url: "/admin/reports",
    headers: { cookie: moderator.cookie },
  });
  return reportedJamListSchema.parse(res.json()).jams;
}

describe("POST /jams/:id/reports", () => {
  it("saves a report with its reason and details", async () => {
    const jamId = await publicJam();
    const res = await report(jamId, visitor.cookie, {
      reason: "offensive",
      details: " Rude title ",
    });

    expect(res.statusCode).toBe(204);
    const saved = await db.report.findFirstOrThrow();
    expect(saved).toMatchObject({
      jamId,
      reason: "offensive",
      details: "Rude title",
      status: "open",
    });
  });

  it("takes one report per person per jam", async () => {
    const jamId = await publicJam();
    await report(jamId);
    const again = await report(jamId);

    expect(again.statusCode).toBe(409);
    expect(await db.report.count()).toBe(1);
  });

  it("won't let owners report their own jam", async () => {
    const jamId = await publicJam();
    expect((await report(jamId, owner.cookie)).statusCode).toBe(400);
  });

  it("needs a signed-in user", async () => {
    const jamId = await publicJam();
    expect((await report(jamId, "")).statusCode).toBe(401);
  });

  it("refuses an unknown reason", async () => {
    const jamId = await publicJam();
    expect((await report(jamId, visitor.cookie, { reason: "boring" })).statusCode).toBe(400);
  });
});

describe("GET /admin/reports", () => {
  it("lists jams with open reports, most reported first", async () => {
    const once = await publicJam("Reported once");
    const twice = await publicJam("Reported twice");
    await publicJam("Fine");
    await report(once);
    await report(twice);
    await report(twice, moderator.cookie);

    const jams = await reportedJams();
    expect(jams.map((jam) => jam.title)).toEqual(["Reported twice", "Reported once"]);
    expect(jams[0]?.reports.map((r) => r.reporter.name)).toEqual(["Ben", "Mo"]);
  });

  it("is for moderators only", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/admin/reports",
      headers: { cookie: visitor.cookie },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("POST /admin/jams/:id/moderate", () => {
  it("hides a jam: gone from Explore and its link, except for its owner", async () => {
    const jamId = await publicJam();
    await report(jamId);

    expect((await moderate(jamId, "hide")).statusCode).toBe(204);

    const explore = await app.inject({ method: "GET", url: "/jams" });
    expect(jamListSchema.parse(explore.json()).jams).toEqual([]);
    expect((await getJam(jamId)).statusCode).toBe(404);
    expect((await getJam(jamId, visitor.cookie)).statusCode).toBe(404);
    expect(jamSchema.parse((await getJam(jamId, owner.cookie)).json()).isHidden).toBe(true);
    expect((await getJam(jamId, moderator.cookie)).statusCode).toBe(200);
    // Its reports are closed, so it leaves the moderation list.
    expect(await reportedJams()).toEqual([]);
  });

  it("stops new layers on a hidden jam from anyone but the owner", async () => {
    const jamId = await publicJam();
    await moderate(jamId, "hide");
    const res = await app.inject({
      method: "POST",
      url: `/jams/${jamId}/layers`,
      headers: { cookie: visitor.cookie },
      payload: {
        name: "Bass",
        kind: "take",
        mix: { volume: 1, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 },
        audioKey: `audio/${randomUUID()}.wav`,
      },
    });
    expect(res.statusCode).toBe(404);
  });

  it("dismisses reports and leaves the jam up", async () => {
    const jamId = await publicJam();
    await report(jamId);

    expect((await moderate(jamId, "dismiss")).statusCode).toBe(204);

    expect(await reportedJams()).toEqual([]);
    expect((await getJam(jamId)).statusCode).toBe(200);
    expect((await db.report.findFirstOrThrow()).status).toBe("dismissed");
  });

  it("puts a hidden jam back", async () => {
    const jamId = await publicJam();
    await moderate(jamId, "hide");
    await moderate(jamId, "unhide");
    expect((await getJam(jamId)).statusCode).toBe(200);
  });

  it("is for moderators only", async () => {
    const jamId = await publicJam();
    expect((await moderate(jamId, "hide", visitor.cookie)).statusCode).toBe(403);
    expect((await moderate(jamId, "hide", owner.cookie)).statusCode).toBe(403);
    expect((await getJam(jamId)).statusCode).toBe(200);
  });
});

describe("GET /me", () => {
  it("says whether the user is a moderator", async () => {
    const asVisitor = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: visitor.cookie },
    });
    const asModerator = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: moderator.cookie },
    });
    expect(meSchema.parse(asVisitor.json())).toEqual({ ...visitor.user, isAdmin: false });
    expect(meSchema.parse(asModerator.json()).isAdmin).toBe(true);
  });
});
