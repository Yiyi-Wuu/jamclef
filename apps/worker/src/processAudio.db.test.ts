// Runs real FFmpeg against a real Postgres (`npm run test:db`). Storage is
// kept in memory.
import { createDb } from "@jamclef/api/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { decodeFlacToPcm, ffmpegPath } from "./ffmpeg";
import { processAudio, type AudioFiles } from "./processAudio";
import { PIPELINE_VERSION, WAVEFORM_POINTS } from "@jamclef/shared";
import { makeWav, testTone } from "./test/wav";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const db = createDb(process.env.TEST_DATABASE_URL);
const FFMPEG = ffmpegPath();
const KEY = "audio/00000000-0000-4000-8000-000000000001.wav";
const FLAC_KEY = "audio/00000000-0000-4000-8000-000000000001.flac";

let stored: Map<string, Uint8Array>;
let reads: number;
const files: AudioFiles = {
  read: async (key) => {
    reads++;
    const bytes = stored.get(key);
    if (!bytes) throw new Error(`no file at ${key}`);
    return bytes;
  },
  write: async (key, bytes) => void stored.set(key, bytes),
};
const deps = { db, files, ffmpegPath: FFMPEG };

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "JamMember", "Report", "Layer", "Jam", "AudioFile"`;
  stored = new Map();
  reads = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

async function upload(bytes: Uint8Array) {
  stored.set(KEY, bytes);
  await db.audioFile.create({ data: { key: KEY } });
}

/** The samples in a FLAC file, decoded by FFmpeg. */
async function samplesOf(flac: Uint8Array): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "jamclef-test-"));
  try {
    await writeFile(join(dir, "x.flac"), flac);
    return await decodeFlacToPcm(FFMPEG, join(dir, "x.flac"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("processAudio", () => {
  it("makes a smaller FLAC copy with exactly the same samples", async () => {
    const wav = makeWav([testTone(2, 48000), testTone(2, 48000, 660)], 48000);
    await upload(wav);

    expect(await processAudio(KEY, deps)).toBe("ready");

    const flac = stored.get(FLAC_KEY);
    expect(flac).toBeDefined();
    expect(flac!.length).toBeLessThan(wav.length);
    expect((await samplesOf(flac!)).equals(Buffer.from(wav.subarray(44)))).toBe(true);
    expect(await db.audioFile.findUnique({ where: { key: KEY } })).toMatchObject({
      status: "ready",
      flacKey: FLAC_KEY,
      durationSeconds: 2,
      sampleRate: 48000,
      channels: 2,
      version: PIPELINE_VERSION,
      error: null,
    });
  });

  it("measures loudness and a waveform", async () => {
    await upload(makeWav([testTone(2, 48000)], 48000));
    await processAudio(KEY, deps);

    const row = await db.audioFile.findUniqueOrThrow({ where: { key: KEY } });
    // A sine at half volume with a little noise: about -9 LUFS.
    expect(row.loudnessLufs).toBeGreaterThan(-12);
    expect(row.loudnessLufs).toBeLessThan(-6);
    expect(row.peaks).toHaveLength(WAVEFORM_POINTS);
    expect(Math.max(...row.peaks)).toBeGreaterThan(0.5);
  });

  it("stores no loudness for silence", async () => {
    await upload(makeWav([new Float32Array(48000)], 48000));
    await processAudio(KEY, deps);

    const row = await db.audioFile.findUniqueOrThrow({ where: { key: KEY } });
    expect(row.loudnessLufs).toBeNull();
    expect(row.peaks.every((peak) => peak === 0)).toBe(true);
  });

  it("processes a file again when an older version made it", async () => {
    await upload(makeWav([testTone(0.5, 48000)], 48000));
    await db.audioFile.update({
      where: { key: KEY },
      data: { status: "ready", version: PIPELINE_VERSION - 1, flacKey: FLAC_KEY },
    });

    expect(await processAudio(KEY, deps)).toBe("ready");
    const row = await db.audioFile.findUniqueOrThrow({ where: { key: KEY } });
    expect(row).toMatchObject({ status: "ready", version: PIPELINE_VERSION });
    expect(row.peaks).toHaveLength(WAVEFORM_POINTS);
  });

  it("keeps the exact length, so loops stay in time", async () => {
    // An odd number of samples, which doesn't fill FLAC's blocks evenly.
    const wav = makeWav([testTone(1, 44100).subarray(0, 44_099)], 44100);
    await upload(wav);
    await processAudio(KEY, deps);
    expect((await samplesOf(stored.get(FLAC_KEY)!)).length).toBe(44_099 * 2);
  });

  it("marks a file that isn't a WAV as failed, without retrying", async () => {
    await upload(new TextEncoder().encode("<html>not audio</html>"));

    expect(await processAudio(KEY, deps)).toBe("invalid");
    expect(stored.has(FLAC_KEY)).toBe(false);
    expect(await db.audioFile.findUnique({ where: { key: KEY } })).toMatchObject({
      status: "failed",
      error: "Not a WAV file",
    });
  });

  it("does nothing the second time, so a repeated job is harmless", async () => {
    await upload(makeWav([testTone(0.5, 48000)], 48000));
    await processAudio(KEY, deps);

    expect(await processAudio(KEY, deps)).toBe("already-done");
    expect(reads).toBe(1);
  });

  it("ignores a key it has no row for", async () => {
    expect(await processAudio("audio/missing.wav", deps)).toBe("unknown");
  });

  it("throws when storage can't be reached, so the queue retries", async () => {
    await db.audioFile.create({ data: { key: KEY } });
    await expect(processAudio(KEY, deps)).rejects.toThrow(/no file/);
    expect(await db.audioFile.findUnique({ where: { key: KEY } })).toMatchObject({
      status: "waiting",
    });
  });
});
