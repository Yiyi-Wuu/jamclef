// Shared pieces for API tests.
import { randomUUID } from "node:crypto";
import { createAuth } from "../auth";
import { createDb } from "../db";
import type { Db } from "../db";
import type { AudioStore } from "../storage";

/** Connects to the test database (only in `npm run test:db`). */
export function testDb(): Db {
  return createDb(process.env.TEST_DATABASE_URL);
}

/** Deletes every row, so each test starts from an empty database. */
export async function resetDb(db: Db): Promise<void> {
  await db.$executeRaw`TRUNCATE "Layer", "Jam", "Session", "Account", "Verification", "User"`;
}

/**
 * Storage kept in memory. `files` maps each "uploaded" key to its size;
 * tests add to it to pretend the browser finished an upload.
 */
export function fakeAudioStore() {
  const files = new Map<string, number>();
  const store: AudioStore = {
    newKey: () => `audio/${randomUUID()}.wav`,
    uploadUrl: async (key, byteSize) => `http://storage.test/upload/${key}?bytes=${byteSize}`,
    downloadUrl: async (key) => `http://storage.test/${key}`,
    size: async (key) => files.get(key) ?? null,
  };
  return { files, store };
}

export const TEST_SITE_URL = "http://localhost:5173";

/** Sign-in set up with made-up Google credentials, for tests. */
export function testAuth(db: Db) {
  return createAuth(db, {
    BETTER_AUTH_URL: TEST_SITE_URL,
    BETTER_AUTH_SECRET: "test-only-secret-that-is-long-enough-to-use",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
  });
}
