// Hands new audio files to the worker by adding jobs to the BullMQ queue.
//
// The AudioFile row is saved in the same transaction as the jam or layer,
// and the job is added after that commits. If adding the job fails (say
// Redis is down), the file still has a "waiting" row, and the worker's sweep
// finds it and queues it again. So a file can be late, but never lost.
import {
  AUDIO_QUEUE,
  audioJobOptions,
  PROCESS_AUDIO_JOB,
  type ProcessAudioJob,
} from "@jamclef/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

/** What the routes need from the queue, so tests can pass a fake. */
export interface AudioJobs {
  /** Queues each file for processing. Queuing a file twice runs it once. */
  enqueue(keys: string[]): Promise<void>;
}

/**
 * Connects to Redis at REDIS_URL for adding jobs. When Redis is down, adding
 * fails straight away instead of waiting to reconnect, so a save request
 * never hangs; the sweep queues the file later.
 */
export function bullmqAudioJobs(redisUrl = process.env.REDIS_URL): AudioJobs & {
  close(): Promise<void>;
} {
  if (!redisUrl) throw new Error("REDIS_URL is not set");
  const connection = new Redis(redisUrl, { enableOfflineQueue: false, maxRetriesPerRequest: 1 });
  // Without a listener, connection errors would crash the process.
  connection.on("error", (error) => console.error("redis:", error.message));
  const queue = new Queue<ProcessAudioJob>(AUDIO_QUEUE, { connection });
  return {
    async enqueue(keys) {
      await queue.addBulk(
        keys.map((key) => ({ name: PROCESS_AUDIO_JOB, data: { key }, opts: audioJobOptions(key) })),
      );
    },
    close: async () => {
      await queue.close();
      connection.disconnect();
    },
  };
}
