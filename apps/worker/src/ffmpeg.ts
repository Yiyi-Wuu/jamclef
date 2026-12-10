// Runs FFmpeg as a separate program. The ffmpeg-static package downloads a
// ready-built FFmpeg when npm installs it, so nothing has to be set up by
// hand. FFMPEG_PATH can point at a different one, such as a system FFmpeg.
import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";

/** Where FFmpeg is: FFMPEG_PATH if set, otherwise the one ffmpeg-static installed. */
export function ffmpegPath(env: NodeJS.ProcessEnv = process.env): string {
  const path = env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null);
  if (!path) throw new Error("No FFmpeg found. Set FFMPEG_PATH.");
  return path;
}

/** Longest one FFmpeg run may take before it's stopped. */
const TIMEOUT_MS = 60_000;

/** Runs FFmpeg with `args` and returns what it wrote to standard output. */
export function runFfmpeg(path: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(path, ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], {
      timeout: TIMEOUT_MS,
    });
    const out: Buffer[] = [];
    let errors = "";
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (errors += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) return resolve(Buffer.concat(out));
      const why = signal ? `was stopped (${signal})` : `exited with code ${code}`;
      reject(new Error(`FFmpeg ${why}: ${errors.trim().slice(0, 500)}`));
    });
  });
}

/** Converts the WAV file at `wavPath` to FLAC at `flacPath`. */
export async function encodeFlac(path: string, wavPath: string, flacPath: string): Promise<void> {
  // -f wav: read the input only as WAV, whatever it contains.
  // -map_metadata -1: copy no tags from the upload.
  // -compression_level 8: smallest file; still lossless, just slower to make.
  await runFfmpeg(path, [
    "-f",
    "wav",
    "-i",
    wavPath,
    "-map_metadata",
    "-1",
    "-c:a",
    "flac",
    "-compression_level",
    "8",
    "-y",
    flacPath,
  ]);
}

/** Decodes the FLAC file at `flacPath` back to raw 16-bit samples, as stored in a WAV. */
export function decodeFlacToPcm(path: string, flacPath: string): Promise<Buffer> {
  return runFfmpeg(path, ["-i", flacPath, "-f", "s16le", "-c:a", "pcm_s16le", "pipe:1"]);
}
