// Finds files that have waited too long and queues them again.
//
// The API queues each file right after saving it, but that can fail (Redis
// down, the server restarting at the wrong moment). The database row is saved
// either way, so this sweep is the safety net: no file stays waiting forever.
// It also upgrades files processed by an older version of the worker.
import type { Db } from "@jamclef/api/db";
import { PIPELINE_VERSION } from "@jamclef/shared";

/** How long a file waits before the sweep queues it again. */
export const SWEEP_AFTER_MS = 2 * 60_000;
/** Most files queued by one sweep, so a big backlog is worked through in steps. */
export const SWEEP_BATCH = 100;

/**
 * Queues files still waiting after SWEEP_AFTER_MS, and ready files made by an
 * older PIPELINE_VERSION. Returns their keys.
 */
export async function sweepWaiting(
  db: Db,
  enqueue: (keys: string[]) => Promise<void>,
  now = new Date(),
): Promise<string[]> {
  const rows = await db.audioFile.findMany({
    where: {
      OR: [
        { status: "waiting", createdAt: { lt: new Date(now.getTime() - SWEEP_AFTER_MS) } },
        { status: "ready", version: { lt: PIPELINE_VERSION } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: SWEEP_BATCH,
    select: { key: true },
  });
  const keys = rows.map((row) => row.key);
  if (keys.length > 0) await enqueue(keys);
  return keys;
}
