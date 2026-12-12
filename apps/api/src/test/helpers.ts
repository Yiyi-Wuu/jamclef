// Shared pieces for API tests.
import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { testUtils } from "better-auth/plugins";
import { createAuth } from "../auth";
import { createDb } from "../db";
import type { Db } from "../db";
import type { AudioJobs } from "../audioJobs";
import type { AudioStore } from "../storage";

/** Connects to the test database (only in `npm run test:db`). */
export function testDb(): Db {
  return createDb(process.env.TEST_DATABASE_URL);
}

/** Deletes every row, so each test starts from an empty database. */
export async function resetDb(db: Db): Promise<void> {
  await db.$executeRaw`TRUNCATE "JamMember", "Follow", "Report", "Layer", "Jam", "AudioFile", "Session", "Account", "Verification", "User"`;
}

/**
 * Storage kept in memory. `files` maps each "uploaded" key to its size;
 * tests add to it to pretend the browser finished an upload. `contents`
 * holds the bytes of files whose contents matter, such as cover pictures.
 */
export function fakeAudioStore() {
  const files = new Map<string, number>();
  const contents = new Map<string, Uint8Array>();
  const store: AudioStore = {
    newKey: () => `audio/${randomUUID()}.wav`,
    uploadUrl: async (key, byteSize) => `http://storage.test/upload/${key}?bytes=${byteSize}`,
    downloadUrl: async (key) => `http://storage.test/${key}`,
    size: async (key) => files.get(key) ?? contents.get(key)?.byteLength ?? null,
    newCoverKey: () => `covers/${randomUUID()}.jpg`,
    coverUploadUrl: async (key, byteSize) => `http://storage.test/upload/${key}?bytes=${byteSize}`,
    readStart: async (key, byteCount) => contents.get(key)?.slice(0, byteCount) ?? null,
  };
  return { files, contents, store };
}

/**
 * A queue kept in memory. `queued` lists every key added, in order. Set
 * `failing` to make enqueue throw, as if Redis were down.
 */
export function fakeAudioJobs() {
  const state = { queued: [] as string[], failing: false };
  const jobs: AudioJobs = {
    enqueue: async (keys) => {
      if (state.failing) throw new Error("Redis is down");
      state.queued.push(...keys);
    },
  };
  return { state, jobs };
}

/** Adds an AudioFile row, for tests that save jams or layers straight to the database. */
export async function audioFile(db: Db, key = `audio/${randomUUID()}.wav`): Promise<string> {
  await db.audioFile.create({ data: { key } });
  return key;
}

export const TEST_SITE_URL = "http://localhost:5173";

const TEST_SECRET = "test-only-secret-that-is-long-enough-to-use";

/** Sign-in set up with made-up Google credentials, for tests. */
export function testAuth(db: Db) {
  return createAuth(db, {
    BETTER_AUTH_URL: TEST_SITE_URL,
    BETTER_AUTH_SECRET: TEST_SECRET,
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
  });
}

/**
 * Adds a user and signs them in without Google. Returns the user and the
 * cookie header that proves the sign-in, signed with the same secret as
 * testAuth so the app accepts it.
 */
export async function signedInUser(db: Db, name: string) {
  const helper = betterAuth({
    database: prismaAdapter(db, { provider: "postgresql" }),
    secret: TEST_SECRET,
    baseURL: TEST_SITE_URL,
    plugins: [testUtils()],
  });
  const { test } = await helper.$context;
  const user = await test.saveUser(test.createUser({ name }));
  const { headers } = await test.login({ userId: user.id });
  return {
    user: { id: user.id, name: user.name },
    email: user.email,
    cookie: headers.get("cookie") ?? "",
  };
}
