// Background worker:
// - takes audio jobs off the BullMQ queue and processes them (processAudio.ts)
// - every minute, queues any file left waiting or made by an older version (sweep.ts)
// - every 6 hours, deletes audio nobody uses (cleanup.ts)
//
// A job that throws is retried with growing waits (audioJobOptions in
// packages/shared). After the last try fails, the file is marked failed and
// the website keeps using its WAV.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { bullmqAudioJobs } from "@jamclef/api/audioJobs";
import { createDb } from "@jamclef/api/db";
import { createStorage, deleteFiles, listFiles, readFile, writeFile } from "@jamclef/api/storage";
import { AUDIO_QUEUE, processAudioJobSchema, type ProcessAudioJob } from "@jamclef/shared";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { cleanUpUnusedAudio } from "./cleanup";
import { ffmpegPath } from "./ffmpeg";
import { markFailed, processAudio } from "./processAudio";
import { sweepWaiting } from "./sweep";

// Settings come from the repo's .env in development, like the API.
const envFile = join(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) throw new Error("REDIS_URL is not set");
// A worker waits on Redis for new jobs, so its connection must keep retrying
// for as long as Redis is down (BullMQ requires maxRetriesPerRequest: null).
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
connection.on("error", (error) => console.error("redis:", error.message));

/** Jobs run at the same time. FFmpeg uses one core per job. */
const CONCURRENCY = 2;
const SWEEP_EVERY_MS = 60_000;
const CLEANUP_EVERY_MS = 6 * 60 * 60_000;
/** The first cleanup waits a little, so restarts during development don't each run one. */
const FIRST_CLEANUP_AFTER_MS = 5 * 60_000;

const db = createDb();
const storage = createStorage();
const deps = {
  db,
  ffmpegPath: ffmpegPath(),
  files: {
    read: (key: string) => readFile(storage, key),
    write: (key: string, bytes: Uint8Array, type: string) => writeFile(storage, key, bytes, type),
  },
};

const jobs = bullmqAudioJobs(redisUrl);

const worker = new Worker<ProcessAudioJob>(
  AUDIO_QUEUE,
  async (job) => {
    const { key } = processAudioJobSchema.parse(job.data);
    const started = performance.now();
    const outcome = await processAudio(key, deps);
    const ms = Math.round(performance.now() - started);
    console.log(`worker: ${key} → ${outcome} in ${ms} ms (try ${job.attemptsMade + 1})`);
    return outcome;
  },
  { connection, concurrency: CONCURRENCY },
);

worker.on("failed", (job, error) => {
  if (!job) return;
  const lastTry = job.attemptsMade >= (job.opts.attempts ?? 1);
  console.error(`worker: ${job.data.key} failed (try ${job.attemptsMade}): ${error.message}`);
  if (lastTry) {
    markFailed(db, job.data.key, error.message).catch((err: unknown) =>
      console.error("worker: couldn't mark the file failed", err),
    );
  }
});

worker.on("error", (error) => console.error("worker:", error.message));

async function sweep() {
  try {
    const keys = await sweepWaiting(db, jobs.enqueue);
    if (keys.length > 0) console.log(`worker: sweep queued ${keys.length} file(s)`);
  } catch (error) {
    console.error("worker: sweep failed", error);
  }
}

async function cleanUp() {
  try {
    const result = await cleanUpUnusedAudio(db, {
      list: (prefix) => listFiles(storage, prefix),
      remove: (keys) => deleteFiles(storage, keys),
    });
    console.log(`worker: cleanup deleted ${result.files} file(s) and ${result.rows} unused row(s)`);
  } catch (error) {
    console.error("worker: cleanup failed", error);
  }
}

void sweep();
const sweepTimer = setInterval(() => void sweep(), SWEEP_EVERY_MS);
let cleanupTimer = setTimeout(function runCleanup() {
  void cleanUp().finally(() => (cleanupTimer = setTimeout(runCleanup, CLEANUP_EVERY_MS)));
}, FIRST_CLEANUP_AFTER_MS);

// On Ctrl+C or a deploy, let running jobs finish before exiting.
async function shutdown() {
  clearInterval(sweepTimer);
  clearTimeout(cleanupTimer);
  await worker.close();
  await jobs.close();
  connection.disconnect();
  await db.$disconnect();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());

console.log(`worker: listening for jobs on "${AUDIO_QUEUE}"`);
