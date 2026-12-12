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

const TIMING = { bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 4 };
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
      access: isPublic ? "public" : "link",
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

describe("searching Explore", () => {
  async function search(params: Record<string, string>) {
    const res = await app.inject({ method: "GET", url: `/jams?${new URLSearchParams(params)}` });
    return res;
  }

  async function found(params: Record<string, string>) {
    const res = await search(params);
    expect(res.statusCode).toBe(200);
    return jamListSchema.parse(res.json()).jams.map((j) => j.title);
  }

  /** A public jam with its own tempo. */
  async function publicJam(
    ownerId: string,
    title: string,
    bpm = 120,
    beatsPerBar = 4,
    beatUnit = 4,
  ) {
    const row = await jam(ownerId, title, 0, true);
    await db.jam.update({ where: { id: row.id }, data: { bpm, beatsPerBar, beatUnit } });
  }

  it("finds part of a title, ignoring case", async () => {
    await publicJam(owner.user.id, "Sunday Groove");
    await publicJam(owner.user.id, "Night drive");
    expect(await found({ q: "groo" })).toEqual(["Sunday Groove"]);
    expect(await found({ q: "GROOVE" })).toEqual(["Sunday Groove"]);
  });

  it("finds jams by their owner's name", async () => {
    await publicJam(owner.user.id, "Ada's jam");
    await publicJam(guest.user.id, "Something");
    expect(await found({ q: "ben" })).toEqual(["Something"]);
  });

  it("filters by when the jam was posted", async () => {
    await publicJam(owner.user.id, "Today");
    await publicJam(owner.user.id, "Last week");
    await publicJam(owner.user.id, "Last year");
    const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    await db.jam.updateMany({ where: { title: "Today" }, data: { createdAt: daysAgo(0.5) } });
    await db.jam.updateMany({ where: { title: "Last week" }, data: { createdAt: daysAgo(5) } });
    await db.jam.updateMany({ where: { title: "Last year" }, data: { createdAt: daysAgo(200) } });

    expect(await found({ postedWithin: "day" })).toEqual(["Today"]);
    expect(await found({ postedWithin: "week" })).toEqual(["Today", "Last week"]);
    expect(await found({ postedWithin: "year" })).toEqual(["Today", "Last week", "Last year"]);
    expect((await search({ postedWithin: "decade" })).statusCode).toBe(400);
  });

  it("filters by BPM range and beats per bar", async () => {
    await publicJam(owner.user.id, "Slow", 80);
    await publicJam(owner.user.id, "Mid", 120);
    await publicJam(owner.user.id, "Fast", 170);
    await publicJam(owner.user.id, "Waltz", 120, 3);
    expect((await found({ bpmMin: "100", bpmMax: "130" })).sort()).toEqual(["Mid", "Waltz"]);
    expect(await found({ bpmMin: "150" })).toEqual(["Fast"]);
    expect(await found({ beatsPerBar: "3" })).toEqual(["Waltz"]);
  });

  it("filters by time signature, telling 6/8 from 6/4", async () => {
    await publicJam(owner.user.id, "Jig", 120, 6, 8);
    await publicJam(owner.user.id, "Slow six", 120, 6, 4);
    expect(await found({ beatsPerBar: "6", beatUnit: "8" })).toEqual(["Jig"]);
    expect((await found({ beatsPerBar: "6" })).sort()).toEqual(["Jig", "Slow six"]);
    expect((await search({ beatUnit: "3" })).statusCode).toBe(400);
  });

  it("combines the search text and filters", async () => {
    await publicJam(owner.user.id, "Groove A", 90);
    await publicJam(owner.user.id, "Groove B", 140);
    expect(await found({ q: "groove", bpmMin: "100" })).toEqual(["Groove B"]);
  });

  it("still only finds public jams", async () => {
    await jam(owner.user.id, "Secret groove", 0, false);
    expect(await found({ q: "groove" })).toEqual([]);
  });

  it("treats % and _ as plain letters, not wildcards", async () => {
    await publicJam(owner.user.id, "Plain");
    expect(await found({ q: "%" })).toEqual([]);
    expect(await found({ q: "_" })).toEqual([]);
  });

  it("ignores an empty search", async () => {
    await publicJam(owner.user.id, "Plain");
    expect(await found({ q: "  " })).toEqual(["Plain"]);
  });

  it("refuses a BPM range that's backwards or out of range", async () => {
    expect((await search({ bpmMin: "150", bpmMax: "100" })).statusCode).toBe(400);
    expect((await search({ bpmMin: "abc" })).statusCode).toBe(400);
    expect((await search({ beatsPerBar: "99" })).statusCode).toBe(400);
  });
});
