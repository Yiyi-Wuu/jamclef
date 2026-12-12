// Sharing a jam like a Google Doc: who can open it and add to it, against a
// real Postgres.
import { randomUUID } from "node:crypto";
import { jamListSchema, jamMemberListSchema, jamSchema } from "@jamclef/shared";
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
const MIX = { volume: 1, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 };

const db = testDb();
let app: ReturnType<typeof buildApp>;
let audio: ReturnType<typeof fakeAudioStore>;
let owner: Awaited<ReturnType<typeof signedInUser>>;
let friend: Awaited<ReturnType<typeof signedInUser>>;
let stranger: Awaited<ReturnType<typeof signedInUser>>;

beforeEach(async () => {
  await resetDb(db);
  audio = fakeAudioStore();
  app = buildApp({ db, audio: audio.store, auth: testAuth(db), jobs: fakeAudioJobs().jobs });
  owner = await signedInUser(db, "Ada");
  friend = await signedInUser(db, "Ben");
  stranger = await signedInUser(db, "Cy");
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

async function jamWith(access: "private" | "link" | "public", title = "Secret song") {
  const jam = await db.jam.create({
    data: { title, ownerId: owner.user.id, access, audioKey: await audioFile(db), ...TIMING },
  });
  return jam.id;
}

function share(jamId: string, email: string, role: string, cookie = owner.cookie) {
  return app.inject({
    method: "PUT",
    url: `/jams/${jamId}/members`,
    headers: { cookie },
    payload: { email, role },
  });
}

function unshare(jamId: string, email: string, cookie = owner.cookie) {
  return app.inject({
    method: "DELETE",
    url: `/jams/${jamId}/members`,
    headers: { cookie },
    payload: { email },
  });
}

function open(jamId: string, cookie?: string) {
  return app.inject({ method: "GET", url: `/jams/${jamId}`, headers: cookie ? { cookie } : {} });
}

function addLayer(jamId: string, cookie: string) {
  const audioKey = `audio/${randomUUID()}.wav`;
  audio.files.set(audioKey, 1000);
  return app.inject({
    method: "POST",
    url: `/jams/${jamId}/layers`,
    headers: { cookie },
    payload: { name: "Bass", kind: "take", mix: MIX, audioKey },
  });
}

describe("a private jam", () => {
  it("is not found for anyone the owner hasn't added, signed in or not", async () => {
    const jamId = await jamWith("private");
    expect((await open(jamId)).statusCode).toBe(404);
    expect((await open(jamId, stranger.cookie)).statusCode).toBe(404);
    expect((await addLayer(jamId, stranger.cookie)).statusCode).toBe(404);
    expect(jamSchema.parse((await open(jamId, owner.cookie)).json()).canAddLayers).toBe(true);
  });

  it("opens for a listener, who can't add layers", async () => {
    const jamId = await jamWith("private");
    await share(jamId, friend.email, "listener");

    const res = await open(jamId, friend.cookie);
    expect(res.statusCode).toBe(200);
    expect(jamSchema.parse(res.json()).canAddLayers).toBe(false);
    expect((await addLayer(jamId, friend.cookie)).statusCode).toBe(403);
  });

  it("lets a contributor add layers, which wait for the owner", async () => {
    const jamId = await jamWith("private");
    await share(jamId, friend.email, "contributor");

    expect(jamSchema.parse((await open(jamId, friend.cookie)).json()).canAddLayers).toBe(true);
    const res = await addLayer(jamId, friend.cookie);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: "pending" });
  });

  it("matches the email whatever its capital letters", async () => {
    const jamId = await jamWith("private");
    await share(jamId, ` ${friend.email.toUpperCase()} `, "listener");
    expect((await open(jamId, friend.cookie)).statusCode).toBe(200);
  });

  it("closes again once the owner removes someone", async () => {
    const jamId = await jamWith("private");
    await share(jamId, friend.email, "contributor");
    const res = await unshare(jamId, friend.email);
    expect(jamMemberListSchema.parse(res.json()).members).toEqual([]);
    expect((await open(jamId, friend.cookie)).statusCode).toBe(404);
  });

  it("stays off Explore and the feed", async () => {
    await jamWith("private");
    const explore = await app.inject({ method: "GET", url: "/jams" });
    expect(jamListSchema.parse(explore.json()).jams).toEqual([]);
  });
});

describe("link-only and public jams", () => {
  it("open for anyone, and anyone signed in can add layers", async () => {
    for (const access of ["link", "public"] as const) {
      const jamId = await jamWith(access);
      expect(jamSchema.parse((await open(jamId)).json()).canAddLayers).toBe(false);
      expect(jamSchema.parse((await open(jamId, stranger.cookie)).json()).canAddLayers).toBe(true);
    }
  });

  it("give added people the link's rights if those are more, like a Google Doc", async () => {
    const jamId = await jamWith("link");
    await share(jamId, friend.email, "listener");
    // They could open the link anyway, so a listener role takes nothing away.
    expect(jamSchema.parse((await open(jamId, friend.cookie)).json()).canAddLayers).toBe(true);
  });
});

describe("the people list", () => {
  it("adds people, changes a role without adding twice, oldest first", async () => {
    const jamId = await jamWith("private");
    await share(jamId, "zoe@example.com", "listener");
    await share(jamId, friend.email, "listener");
    const res = await share(jamId, "zoe@example.com", "contributor");

    expect(res.statusCode).toBe(200);
    expect(jamMemberListSchema.parse(res.json()).members).toEqual([
      { email: "zoe@example.com", role: "contributor" },
      { email: friend.email, role: "listener" },
    ]);
  });

  it("takes emails that have no account yet, without saying so", async () => {
    const jamId = await jamWith("private");
    const res = await share(jamId, "not-signed-up@example.com", "listener");
    expect(res.statusCode).toBe(200);
  });

  it("refuses the owner's own email and anything that isn't an email", async () => {
    const jamId = await jamWith("private");
    expect((await share(jamId, owner.email, "listener")).statusCode).toBe(400);
    expect((await share(jamId, "not an email", "listener")).statusCode).toBe(400);
    expect((await share(jamId, friend.email, "editor")).statusCode).toBe(400);
  });

  it("is for the owner only", async () => {
    const jamId = await jamWith("private");
    await share(jamId, friend.email, "contributor");
    expect((await share(jamId, stranger.email, "listener", friend.cookie)).statusCode).toBe(403);
    expect((await unshare(jamId, friend.email, friend.cookie)).statusCode).toBe(403);
    const list = await app.inject({
      method: "GET",
      url: `/jams/${jamId}/members`,
      headers: { cookie: friend.cookie },
    });
    expect(list.statusCode).toBe(403);
    expect((await share(randomUUID(), friend.email, "listener")).statusCode).toBe(404);
  });
});

describe("GET /me/jams?role=shared", () => {
  it("lists the jams someone was added to", async () => {
    const shared = await jamWith("private", "Shared with Ben");
    await jamWith("private", "Not shared");
    await share(shared, friend.email, "listener");

    const res = await app.inject({
      method: "GET",
      url: "/me/jams?role=shared",
      headers: { cookie: friend.cookie },
    });
    expect(jamListSchema.parse(res.json()).jams.map((jam) => jam.title)).toEqual([
      "Shared with Ben",
    ]);
  });
});

describe("PUT /me/avatar", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

  function setAvatar(avatarKey: string | null, cookie = friend.cookie) {
    return app.inject({
      method: "PUT",
      url: "/me/avatar",
      headers: { cookie },
      payload: { avatarKey },
    });
  }

  it("sets an uploaded picture, and removes it again", async () => {
    const key = `covers/${randomUUID()}.jpg`;
    audio.contents.set(key, JPEG);

    const set = await setAvatar(key);
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({
      photoUrl: `http://storage.test/${key}`,
      hasUploadedPhoto: true,
    });

    const removed = await setAvatar(null);
    expect(removed.json()).toMatchObject({ photoUrl: null, hasUploadedPhoto: false });
  });

  it("refuses a picture that wasn't uploaded or isn't a JPEG", async () => {
    const missing = `covers/${randomUUID()}.jpg`;
    const notJpeg = `covers/${randomUUID()}.jpg`;
    audio.contents.set(notJpeg, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect((await setAvatar(missing)).statusCode).toBe(400);
    expect((await setAvatar(notJpeg)).statusCode).toBe(400);
    expect((await setAvatar("audio/x.wav")).statusCode).toBe(400);
  });

  it("needs a signed-in user", async () => {
    expect((await setAvatar(null, "")).statusCode).toBe(401);
  });
});
