// The home page's list of jams, against a real Postgres (`npm run test:db`).
import { JAM_PAGE_SIZE, jamListSchema } from "@jamclef/shared";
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
const MIX = { volume: 1, muted: false, offset: 0, trimStart: 0, trimEnd: 8, audioStart: 0 };

const db = testDb();
let app: ReturnType<typeof buildApp>;
let owner: Awaited<ReturnType<typeof signedInUser>>;
let guest: Awaited<ReturnType<typeof signedInUser>>;

beforeEach(async () => {
  await resetDb(db);
  app = buildApp({
    db,
    audio: fakeAudioStore().store,
    auth: testAuth(db),
    jobs: fakeAudioJobs().jobs,
  });
  owner = await signedInUser(db, "Ada");
  guest = await signedInUser(db, "Ben");
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await db.$disconnect();
});

/** Saves a jam straight to the database, `minutesAgo` minutes old. */
async function jam(ownerId: string, title: string, minutesAgo = 0, isPublic = false) {
  const createdAt = new Date(Date.UTC(2026, 11, 6, 12) - minutesAgo * 60_000);
  return db.jam.create({
    data: {
      title,
      ownerId,
      isPublic,
      audioKey: await audioFile(db),
      createdAt,
      ...TIMING,
    },
  });
}

async function layer(jamId: string, authorId: string, status: "pending" | "approved" | "declined") {
  await db.layer.create({
    data: {
      jamId,
      authorId,
      status,
      name: "Take",
      kind: "take",
      audioKey: await audioFile(db),
      ...MIX,
    },
  });
}

async function list(role: string, cookie = owner.cookie, cursor?: string) {
  const query = new URLSearchParams({ role, ...(cursor ? { cursor } : {}) });
  return app.inject({ method: "GET", url: `/me/jams?${query}`, headers: { cookie } });
}

async function titles(role: string, cookie = owner.cookie) {
  return jamListSchema.parse((await list(role, cookie)).json()).jams.map((j) => j.title);
}

describe("GET /me/jams?role=owner", () => {
  it("lists only the viewer's jams, newest first", async () => {
    await jam(owner.user.id, "Old", 10);
    await jam(owner.user.id, "New", 1);
    await jam(guest.user.id, "Someone else's");

    expect(await titles("owner")).toEqual(["New", "Old"]);
  });

  it("counts approved layers and the ones waiting for the owner", async () => {
    const { id } = await jam(owner.user.id, "Groove");
    await layer(id, owner.user.id, "approved");
    await layer(id, guest.user.id, "pending");
    await layer(id, guest.user.id, "pending");
    await layer(id, guest.user.id, "declined");

    const [summary] = jamListSchema.parse((await list("owner")).json()).jams;
    expect(summary).toMatchObject({
      approvedLayers: 1,
      pendingLayers: 2,
      declinedLayers: 0,
      owner: owner.user,
    });
  });

  it("comes in pages that follow on without gaps or repeats", async () => {
    const total = JAM_PAGE_SIZE + 5;
    for (let i = 0; i < total; i++) await jam(owner.user.id, `Jam ${i}`, i);

    const first = jamListSchema.parse((await list("owner")).json());
    expect(first.jams).toHaveLength(JAM_PAGE_SIZE);
    expect(first.nextCursor).not.toBeNull();

    const second = jamListSchema.parse(
      (await list("owner", owner.cookie, first.nextCursor ?? undefined)).json(),
    );
    expect(second.jams).toHaveLength(5);
    expect(second.nextCursor).toBeNull();

    const all = [...first.jams, ...second.jams].map((j) => j.title);
    expect(all).toEqual(Array.from({ length: total }, (_, i) => `Jam ${i}`));
  });

  it("needs a signed-in user", async () => {
    expect((await list("owner", "")).statusCode).toBe(401);
  });

  it("refuses an unknown list", async () => {
    expect((await list("everyone")).statusCode).toBe(400);
  });
});

describe("GET /me/jams?role=contributor", () => {
  it("lists other people's jams the viewer added layers to", async () => {
    const joined = await jam(owner.user.id, "Joined");
    await jam(owner.user.id, "Not joined");
    await layer(joined.id, guest.user.id, "pending");
    // Layers on their own jam don't make them a contributor.
    const own = await jam(guest.user.id, "Guest's own");
    await layer(own.id, guest.user.id, "approved");

    expect(await titles("contributor", guest.cookie)).toEqual(["Joined"]);
  });

  it("counts only the viewer's own layers", async () => {
    const { id } = await jam(owner.user.id, "Groove");
    await layer(id, owner.user.id, "approved");
    await layer(id, guest.user.id, "approved");
    await layer(id, guest.user.id, "pending");
    await layer(id, guest.user.id, "declined");

    const [summary] = jamListSchema.parse((await list("contributor", guest.cookie)).json()).jams;
    expect(summary).toMatchObject({ approvedLayers: 1, pendingLayers: 1, declinedLayers: 1 });
  });
});

describe("GET /jams", () => {
  async function explore(cursor?: string) {
    const query = cursor ? `?cursor=${cursor}` : "";
    return app.inject({ method: "GET", url: `/jams${query}` });
  }

  it("lists everyone's public jams newest first, without signing in", async () => {
    await jam(owner.user.id, "Ada's old", 10, true);
    await jam(guest.user.id, "Ben's new", 1, true);
    await jam(owner.user.id, "Link only", 0, false);

    const res = await explore();

    expect(res.statusCode).toBe(200);
    const titles = jamListSchema.parse(res.json()).jams.map((j) => j.title);
    expect(titles).toEqual(["Ben's new", "Ada's old"]);
  });

  it("counts only approved layers", async () => {
    const { id } = await jam(owner.user.id, "Groove", 0, true);
    await layer(id, owner.user.id, "approved");
    await layer(id, guest.user.id, "pending");
    await layer(id, guest.user.id, "declined");

    const [summary] = jamListSchema.parse((await explore()).json()).jams;
    expect(summary).toMatchObject({ approvedLayers: 1, pendingLayers: 0, declinedLayers: 0 });
  });

  it("comes in pages", async () => {
    for (let i = 0; i < JAM_PAGE_SIZE + 1; i++) await jam(owner.user.id, `Jam ${i}`, i, true);

    const first = jamListSchema.parse((await explore()).json());
    const second = jamListSchema.parse((await explore(first.nextCursor ?? undefined)).json());

    expect(first.jams).toHaveLength(JAM_PAGE_SIZE);
    expect(second.jams.map((j) => j.title)).toEqual([`Jam ${JAM_PAGE_SIZE}`]);
    expect(second.nextCursor).toBeNull();
  });
});

describe("waveform previews", () => {
  it("sends the loop's waveform once it's processed, and null before", async () => {
    const processed = await jam(owner.user.id, "Processed", 1);
    await jam(owner.user.id, "Waiting", 0);
    await db.audioFile.update({
      where: { key: processed.audioKey },
      data: { peaks: [0, 0.5, 1] },
    });

    const { jams } = jamListSchema.parse((await list("owner")).json());
    expect(jams.map((summary) => [summary.title, summary.waveform])).toEqual([
      ["Waiting", null],
      ["Processed", [0, 0.5, 1]],
    ]);
  });
});

describe("cover pictures", () => {
  it("sends a link to the cover, and null for a jam without one", async () => {
    const withCover = await jam(owner.user.id, "With cover", 1);
    await jam(owner.user.id, "Without", 0);
    await db.jam.update({
      where: { id: withCover.id },
      data: { coverKey: "covers/6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11.jpg" },
    });

    const { jams } = jamListSchema.parse((await list("owner")).json());
    expect(jams.map((summary) => [summary.title, summary.coverUrl])).toEqual([
      ["Without", null],
      ["With cover", "http://storage.test/covers/6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11.jpg"],
    ]);
  });
});
