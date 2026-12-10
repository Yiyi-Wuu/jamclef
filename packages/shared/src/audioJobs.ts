// The background job that processes an uploaded audio file. The API adds one
// for each new file; the worker (apps/worker) runs it.
import { z } from "zod";

/** The BullMQ queue the jobs wait in. */
export const AUDIO_QUEUE = "audio";
/** The one kind of job in that queue. */
export const PROCESS_AUDIO_JOB = "process-audio";

export const processAudioJobSchema = z.object({
  /** Storage key of the uploaded WAV file, which is also its AudioFile id. */
  key: z.string().min(1),
});
export type ProcessAudioJob = z.infer<typeof processAudioJobSchema>;

/** Tries before a job counts as failed: 1 try plus 4 retries. */
export const AUDIO_JOB_ATTEMPTS = 5;

/** BullMQ options every audio job gets, whether the API or the sweep adds it. */
export function audioJobOptions(key: string) {
  return {
    // One job id per file. BullMQ ignores a job whose id it already has, so
    // the API and the sweep can both queue a file without it running twice.
    jobId: key,
    attempts: AUDIO_JOB_ATTEMPTS,
    // Waits 2 s, 4 s, 8 s, … between tries, so a brief outage can pass.
    backoff: { type: "exponential" as const, delay: 2000 },
    // Keeps a little history for debugging without filling up Redis.
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  };
}

/** Where the FLAC copy of the WAV at `key` is stored: same name, .flac ending. */
export function flacKeyFor(key: string): string {
  return key.replace(/\.wav$/, "") + ".flac";
}
