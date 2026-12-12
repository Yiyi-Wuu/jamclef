import { createDb } from "@jamclef/api/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PIPELINE_VERSION } from "@jamclef/shared";
import { SWEEP_AFTER_MS, SWEEP_BATCH, sweepWaiting } from "./sweep";

const db = createDb(process.env.TEST_DATABASE_URL);
const NOW = new Date("2026-12-09T12:00:00Z");

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "JamMember", "Report", "Layer", "Jam", "AudioFile"`;
});

afterAll(async () => {
  await db.$disconnect();
});

async function file(
  key: string,
  msAgo: number,
  status: "waiting" | "ready" | "failed" = "waiting",
) {
  // Ready files here are up to date, so only their age matters.
  await db.audioFile.create({
    data: { key, status, version: PIPELINE_VERSION, createdAt: new Date(NOW.getTime() - msAgo) },
  });
}

describe("sweepWaiting", () => {
  it("queues files that have waited too long, oldest first", async () => {
    await file("b", SWEEP_AFTER_MS + 1000);
    await file("a", SWEEP_AFTER_MS + 5000);
    await file("new", 1000);
    await file("done", SWEEP_AFTER_MS + 9000, "ready");
    await file("bad", SWEEP_AFTER_MS + 9000, "failed");

    const queued: string[] = [];
    const keys = await sweepWaiting(db, async (keys) => void queued.push(...keys), NOW);

    expect(keys).toEqual(["a", "b"]);
    expect(queued).toEqual(["a", "b"]);
  });

  it("queues ready files made by an older version", async () => {
    await db.audioFile.create({
      data: { key: "old", status: "ready", version: PIPELINE_VERSION - 1, createdAt: NOW },
    });
    await db.audioFile.create({
      data: { key: "current", status: "ready", version: PIPELINE_VERSION, createdAt: NOW },
    });
    await db.audioFile.create({
      data: { key: "broken", status: "failed", version: 0, createdAt: NOW },
    });

    expect(await sweepWaiting(db, async () => {}, NOW)).toEqual(["old"]);
  });

  it("doesn't call the queue when nothing is waiting", async () => {
    let calls = 0;
    await sweepWaiting(db, async () => void calls++, NOW);
    expect(calls).toBe(0);
  });

  it(`queues at most ${SWEEP_BATCH} at a time`, async () => {
    await db.audioFile.createMany({
      data: Array.from({ length: SWEEP_BATCH + 5 }, (_, i) => ({
        key: `k${i}`,
        createdAt: new Date(NOW.getTime() - SWEEP_AFTER_MS - 1000),
      })),
    });
    expect(await sweepWaiting(db, async () => {}, NOW)).toHaveLength(SWEEP_BATCH);
  });
});
