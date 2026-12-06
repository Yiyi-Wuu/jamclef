// Shared pieces for API tests.
import { randomUUID } from "node:crypto";
import { createDb } from "../db";
import type { Db } from "../db";
import type { AudioStore } from "../storage";

/** Connects to the test database (only in `npm run test:db`). */
export function testDb(): Db {
  return createDb(process.env.TEST_DATABASE_URL);
}

/** Deletes every row, so each test starts from an empty database. */
export async function resetDb(db: Db): Promise<void> {
  await db.$executeRaw`TRUNCATE "Layer", "Jam"`;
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
