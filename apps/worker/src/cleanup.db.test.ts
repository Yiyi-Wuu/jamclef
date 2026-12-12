import { createDb } from "@jamclef/api/db";
import type { StoredFile } from "@jamclef/api/storage";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CLEANUP_AFTER_MS, cleanUpUnusedAudio, type CleanupFiles } from "./cleanup";

const db = createDb(process.env.TEST_DATABASE_URL);
const NOW = new Date("2026-12-09T12:00:00Z");
const OLD = new Date(NOW.getTime() - CLEANUP_AFTER_MS - 60_000);
const RECENT = new Date(NOW.getTime() - 60_000);

let stored: Map<string, Date>;
const files: CleanupFiles = {
  async *list(prefix) {
    // Two pages, like a real listing of many files.
    const all: StoredFile[] = [...stored]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, lastModified]) => ({ key, lastModified }));
    const half = Math.ceil(all.length / 2);
    yield all.slice(0, half);
    yield all.slice(half);
  },
  remove: async (keys) => keys.forEach((key) => stored.delete(key)),
};

let userId: string;

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "JamMember", "Follow", "Report", "Layer", "Jam", "AudioFile", "Session", "Account", "Verification", "User"`;
  stored = new Map();
  const user = await db.user.create({
    data: {
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
      emailVerified: true,
      createdAt: NOW,
      updatedAt: NOW,
    },
  });
  userId = user.id;
});

afterAll(async () => {
  await db.$disconnect();
});

/** A saved jam using `key` for its loop, with the WAV and FLAC in storage. */
async function savedJam(key: string) {
  await db.audioFile.create({
    data: { key, status: "ready", flacKey: `${key}.flac`, createdAt: OLD },
  });
  await db.jam.create({
    data: { title: "Jam", bpm: 120, beatsPerBar: 4, bars: 4, audioKey: key, ownerId: userId },
  });
  stored.set(key, OLD);
  stored.set(`${key}.flac`, OLD);
}

describe("cleanUpUnusedAudio", () => {
  it("deletes old uploads that were never saved", async () => {
    stored.set("audio/abandoned.wav", OLD);
    const result = await cleanUpUnusedAudio(db, files, NOW);
    expect(stored.has("audio/abandoned.wav")).toBe(false);
    expect(result).toEqual({ rows: 0, files: 1 });
  });

  it("leaves recent uploads alone, since someone may still be saving", async () => {
    stored.set("audio/just-uploaded.wav", RECENT);
    await cleanUpUnusedAudio(db, files, NOW);
    expect(stored.has("audio/just-uploaded.wav")).toBe(true);
  });

  it("keeps files that a jam uses, and their FLAC copies", async () => {
    await savedJam("audio/used.wav");
    expect(await cleanUpUnusedAudio(db, files, NOW)).toEqual({ rows: 0, files: 0 });
    expect([...stored.keys()].sort()).toEqual(["audio/used.wav", "audio/used.wav.flac"]);
  });

  it("deletes rows nothing points at any more, with their files", async () => {
    await savedJam("audio/gone.wav");
    await db.jam.deleteMany();

    expect(await cleanUpUnusedAudio(db, files, NOW)).toEqual({ rows: 1, files: 2 });
    expect(stored.size).toBe(0);
    expect(await db.audioFile.count()).toBe(0);
  });

  it("keeps a new row that isn't used yet", async () => {
    await db.audioFile.create({ data: { key: "audio/saving.wav", createdAt: RECENT } });
    stored.set("audio/saving.wav", RECENT);
    expect(await cleanUpUnusedAudio(db, files, NOW)).toEqual({ rows: 0, files: 0 });
  });

  it("only looks inside the audio folder", async () => {
    stored.set("other/thing.txt", OLD);
    await cleanUpUnusedAudio(db, files, NOW);
    expect(stored.has("other/thing.txt")).toBe(true);
  });
  it("deletes old pictures nothing uses, and keeps covers and profile pictures", async () => {
    await savedJam("audio/loop.wav");
    await db.jam.updateMany({ data: { coverKey: "covers/used.jpg" } });
    await db.user.updateMany({ data: { avatarKey: "covers/avatar.jpg" } });
    stored.set("covers/used.jpg", OLD);
    stored.set("covers/avatar.jpg", OLD);
    stored.set("covers/replaced.jpg", OLD);
    stored.set("covers/just-uploaded.jpg", RECENT);

    const result = await cleanUpUnusedAudio(db, files, NOW);
    expect(result.files).toBe(1);
    expect([...stored.keys()].filter((key) => key.startsWith("covers/")).sort()).toEqual([
      "covers/avatar.jpg",
      "covers/just-uploaded.jpg",
      "covers/used.jpg",
    ]);
  });
});
