// Following people and the feed, against a real Postgres.
import { followStatusSchema, jamListSchema } from "@jamclef/shared";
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

const TIMING = { bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 4 };

const db = testDb();
let app: ReturnType<typeof buildApp>;
let ada: Awaited<ReturnType<typeof signedInUser>>;
let ben: Awaited<ReturnType<typeof signedInUser>>;
let cy: Awaited<ReturnType<typeof signedInUser>>;

beforeEach(async () => {
  await resetDb(db);
  app = buildApp({
    db,
    audio: fakeAudioStore().store,
    auth: testAuth(db),
    jobs: fakeAudioJobs().jobs,
  });
  ada = await signedInUser(db, "Ada");
  ben = await signedInUser(db, "Ben");
  cy = await signedInUser(db, "Cy");
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

function follow(userId: string, cookie: string, method: "PUT" | "DELETE" = "PUT") {
  return app.inject({ method, url: `/users/${userId}/follow`, headers: { cookie } });
}

async function status(userId: string, cookie?: string) {
  const res = await app.inject({
    method: "GET",
    url: `/users/${userId}/follow`,
    headers: cookie ? { cookie } : {},
  });
  return followStatusSchema.parse(res.json());
}

async function jam(
  ownerId: string,
  title: string,
  { minutesAgo = 0, isPublic = true, hidden = false } = {},
) {
  return db.jam.create({
    data: {
      title,
      ownerId,
      access: isPublic ? "public" : "link",
      hiddenAt: hidden ? new Date() : null,
      audioKey: await audioFile(db),
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      ...TIMING,
    },
  });
}

async function feed(cookie: string) {
  const res = await app.inject({ method: "GET", url: "/feed", headers: { cookie } });
  return jamListSchema.parse(res.json());
}

describe("following", () => {
  it("follows and unfollows, and counts followers", async () => {
    expect((await follow(ben.user.id, ada.cookie)).statusCode).toBe(204);
    await follow(ben.user.id, cy.cookie);
    expect(await status(ben.user.id, ada.cookie)).toEqual({ following: true, followers: 2 });

    expect((await follow(ben.user.id, ada.cookie, "DELETE")).statusCode).toBe(204);
    expect(await status(ben.user.id, ada.cookie)).toEqual({ following: false, followers: 1 });
  });

  it("is fine to follow twice or unfollow someone you don't follow", async () => {
    await follow(ben.user.id, ada.cookie);
    expect((await follow(ben.user.id, ada.cookie)).statusCode).toBe(204);
    expect((await status(ben.user.id)).followers).toBe(1);
    await follow(ben.user.id, ada.cookie, "DELETE");
    expect((await follow(ben.user.id, ada.cookie, "DELETE")).statusCode).toBe(204);
  });

  it("shows the count to people who aren't signed in", async () => {
    await follow(ben.user.id, ada.cookie);
    expect(await status(ben.user.id)).toEqual({ following: false, followers: 1 });
  });

  it("won't follow yourself or someone who doesn't exist", async () => {
    expect((await follow(ada.user.id, ada.cookie)).statusCode).toBe(400);
    expect((await follow("nobody", ada.cookie)).statusCode).toBe(404);
  });

  it("needs a signed-in user to follow", async () => {
    const res = await app.inject({ method: "PUT", url: `/users/${ben.user.id}/follow` });
    expect(res.statusCode).toBe(401);
  });

  it("goes away when either account is deleted", async () => {
    await follow(ben.user.id, ada.cookie);
    await app.inject({ method: "DELETE", url: "/me", headers: { cookie: ben.cookie } });
    expect(await db.follow.count()).toBe(0);
  });
});

describe("GET /feed", () => {
  it("lists public jams of people you follow, newest first", async () => {
    await follow(ben.user.id, ada.cookie);
    await follow(cy.user.id, ada.cookie);
    await jam(ben.user.id, "Ben old", { minutesAgo: 10 });
    await jam(cy.user.id, "Cy new", { minutesAgo: 1 });
    await jam(ada.user.id, "Ada's own");

    const { jams } = await feed(ada.cookie);
    expect(jams.map((j) => j.title)).toEqual(["Cy new", "Ben old"]);
  });

  it("leaves out link-only and hidden jams, and people you don't follow", async () => {
    await follow(ben.user.id, ada.cookie);
    await jam(ben.user.id, "Link only", { isPublic: false });
    await jam(ben.user.id, "Hidden", { hidden: true });
    await jam(cy.user.id, "Not followed");
    expect((await feed(ada.cookie)).jams).toEqual([]);
  });

  it("stops showing someone's jams after you unfollow them", async () => {
    await follow(ben.user.id, ada.cookie);
    await jam(ben.user.id, "Groove");
    await follow(ben.user.id, ada.cookie, "DELETE");
    expect((await feed(ada.cookie)).jams).toEqual([]);
  });

  it("needs a signed-in user", async () => {
    expect((await app.inject({ method: "GET", url: "/feed" })).statusCode).toBe(401);
  });
});
