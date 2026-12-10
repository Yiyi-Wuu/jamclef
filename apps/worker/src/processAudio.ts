// Processes one uploaded audio file:
// 1. Checks that it's a 16-bit PCM WAV (wavInfo.ts).
// 2. Converts it to FLAC with FFmpeg.
// 3. Decodes the FLAC again and checks every sample matches the WAV.
// 4. Measures loudness and a small waveform for previews.
// 5. Stores the FLAC and marks the file ready, with the PIPELINE_VERSION
//    that made it.
//
// FLAC is lossless: it keeps every sample exactly, so layers stay lined up to
// the sample. Lossy formats such as MP3 and AAC add a short silence at the
// start that browsers don't all remove the same way, which would shift
// layers out of time.
//
// Running it again on a file already done by this version does nothing, so
// a job that runs twice is harmless. A file done by an older version is
// processed again; it stays ready meanwhile, so the website keeps its FLAC.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flacKeyFor, PIPELINE_VERSION, WAVEFORM_POINTS } from "@jamclef/shared";
import type { Db } from "@jamclef/api/db";
import { decodeFlacToPcm, encodeFlac, measureLoudness } from "./ffmpeg";
import { InvalidWavError, readWavInfo, wavPeaks } from "./wavInfo";

/** Reading and writing files in storage, so tests can keep them in memory. */
export interface AudioFiles {
  read(key: string): Promise<Uint8Array>;
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
}

export interface ProcessDeps {
  db: Db;
  files: AudioFiles;
  ffmpegPath: string;
}

/**
 * - ready: the FLAC copy was made.
 * - already-done: this version finished the file before (or it failed), so nothing changed.
 * - invalid: the upload isn't a usable WAV; it's marked failed and not retried.
 * - unknown: no AudioFile row has this key.
 */
export type ProcessOutcome = "ready" | "already-done" | "invalid" | "unknown";

/**
 * Processes the file at `key`. Throws on problems that might pass, such as
 * storage being unreachable, so the queue tries again later.
 */
export async function processAudio(key: string, deps: ProcessDeps): Promise<ProcessOutcome> {
  const { db, files } = deps;
  const row = await db.audioFile.findUnique({ where: { key } });
  if (!row) return "unknown";
  if (row.status === "failed") return "already-done";
  if (row.status === "ready" && row.version >= PIPELINE_VERSION) return "already-done";

  const wav = await files.read(key);
  let info;
  try {
    info = readWavInfo(wav);
  } catch (error) {
    if (!(error instanceof InvalidWavError)) throw error;
    await markFailed(db, key, error.message);
    return "invalid";
  }

  const dir = await mkdtemp(join(tmpdir(), "jamclef-audio-"));
  try {
    const wavPath = join(dir, "in.wav");
    const flacPath = join(dir, "out.flac");
    await writeFile(wavPath, wav);
    await encodeFlac(deps.ffmpegPath, wavPath, flacPath);

    // Lossless means every sample comes back exactly. Checking costs a
    // second or so and catches a broken encoder before anyone hears it.
    const decoded = await decodeFlacToPcm(deps.ffmpegPath, flacPath);
    const original = wav.subarray(info.dataOffset, info.dataOffset + info.dataBytes);
    if (!Buffer.from(original).equals(decoded)) {
      throw new Error(`The FLAC copy of ${key} doesn't match the WAV`);
    }

    const loudnessLufs = await measureLoudness(deps.ffmpegPath, wavPath);
    const peaks = wavPeaks(wav, info, WAVEFORM_POINTS);

    const flacKey = flacKeyFor(key);
    await files.write(flacKey, await readFile(flacPath), "audio/flac");
    await db.audioFile.update({
      where: { key },
      data: {
        status: "ready",
        flacKey,
        durationSeconds: info.durationSeconds,
        sampleRate: info.sampleRate,
        channels: info.channels,
        loudnessLufs,
        peaks,
        version: PIPELINE_VERSION,
        error: null,
      },
    });
    return "ready";
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Marks a file as failed, so the website keeps using its WAV and the sweep skips it. */
export async function markFailed(db: Db, key: string, reason: string): Promise<void> {
  await db.audioFile.updateMany({
    where: { key, status: "waiting" },
    data: { status: "failed", error: reason.slice(0, 1000) },
  });
}
