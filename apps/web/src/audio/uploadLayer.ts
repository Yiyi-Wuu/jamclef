// Turns an audio file the user picks into a layer.
//
// - The browser decodes the file (WAV, MP3, M4A and more, depending on the
//   browser) and converts it to the page's sample rate.
// - Stereo is mixed down to mono, because layers are mono.
// - The whole file is kept, so the layer can later be slid along the loop's
//   timeline to use any part of it. It starts with the first loop, lined up
//   with bar 1, padded with silence if the file is shorter than the loop.
// - Sliding never wraps round. The song can start partway into the loop
//   (silence before it) or end before the loop does (silence after it), but
//   at least MIN_AUDIBLE_SECONDS of it always stays in the loop.
// - Files are limited to 5 minutes. Decoded audio takes far more memory than
//   the file: 5 minutes of mono audio at 48 kHz is about 58 MB.
import { createLayerBuffer } from "./layerBuffer";
import { snapToBeat } from "./layerOffset";

/** Big enough for a 5-minute WAV (about 55 MB). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_SECONDS = 5 * 60;
const MAX_NAME_LENGTH = 40;

/** Averages all channels into one. */
export function mixToMono(channels: Float32Array[]): Float32Array<ArrayBuffer> {
  const length = channels[0]?.length ?? 0;
  const out = new Float32Array(length);
  if (channels.length === 0) return out;
  for (const samples of channels) {
    for (let i = 0; i < length; i++) out[i] = (out[i] ?? 0) + (samples[i] ?? 0);
  }
  for (let i = 0; i < length; i++) out[i] = (out[i] ?? 0) / channels.length;
  return out;
}

/** A track name from a file name: no extension, and not too long. */
export function layerNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  if (base === "") return "Upload";
  return base.length > MAX_NAME_LENGTH ? `${base.slice(0, MAX_NAME_LENGTH - 1)}…` : base;
}

/** Shows a time in a file as "0:04.0" or "1:23.5". */
export function formatFileTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

/** How much of an upload always stays in the loop, however far it's slid. */
export const MIN_AUDIBLE_SECONDS = 0.05;

/**
 * The furthest into a file (seconds) a layer can start and still fill a whole
 * loop with the song.
 */
export function latestAudioStart(fileFrames: number, loopFrames: number, sampleRate: number) {
  return Math.max(0, fileFrames - loopFrames) / sampleRate;
}

/**
 * How far an upload's start (seconds into the file, at bar 1) can go.
 * Negative means the song begins that long after bar 1. Either way, at least
 * MIN_AUDIBLE_SECONDS of the song stays in the loop.
 */
export interface AudioStartRange {
  earliest: number;
  latest: number;
}

export function audioStartRange(fileSeconds: number, loopSeconds: number): AudioStartRange {
  return {
    earliest: Math.min(0, -(loopSeconds - MIN_AUDIBLE_SECONDS)),
    latest: Math.max(0, fileSeconds - MIN_AUDIBLE_SECONDS),
  };
}

export function clampAudioStart(seconds: number, range: AudioStartRange): number {
  return Math.min(Math.max(range.earliest, seconds), range.latest);
}

/**
 * Where the playing window starts while it's dragged along the file.
 * `grabOffset` is how far into the window the pointer grabbed it, so the
 * window doesn't jump under the pointer.
 */
export function dragWindowStart(pointerTime: number, grabOffset: number, range: AudioStartRange) {
  return clampAudioStart(pointerTime - grabOffset, range);
}

/**
 * The new start after dragging an upload `delta` seconds along the loop's
 * timeline. Dragging right plays the song later, so the start moves earlier
 * in the file. With `snap`, the drag moves by whole beats.
 */
export function audioStartAfterDrag(
  start: number,
  delta: number,
  beatLength: number,
  snap: boolean,
  range: AudioStartRange,
): number {
  const change = snap ? snapToBeat(delta, beatLength) : delta;
  return clampAudioStart(start - change, range);
}

/**
 * A short label for where an upload has been slid: "from 0:04.0" when the
 * loop starts 4 s into the song, or "starts +1.2 s" when the song begins
 * 1.2 s after bar 1.
 */
export function formatAudioStart(seconds: number): string {
  const delay = Math.round(-seconds * 10) / 10;
  if (delay > 0) return `starts +${delay.toFixed(1)} s`;
  return `from ${formatFileTime(Math.max(0, seconds))}`;
}

export interface DecodedUpload {
  /** The first loop of the file, ready to add as a layer. */
  buffer: AudioBuffer;
  /** The whole file, mono. */
  fullAudio: Float32Array<ArrayBuffer>;
}

export async function decodeLayerFile(
  context: BaseAudioContext,
  file: File,
  loopFrames: number,
): Promise<DecodedUpload> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("That file is over 100 MB. Try a shorter file, or an MP3.");
  }

  let decoded: AudioBuffer;
  try {
    decoded = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error("Couldn't read that file. Try a WAV, MP3 or M4A file.");
  }
  if (decoded.duration > MAX_UPLOAD_SECONDS) {
    throw new Error("That file is over 5 minutes. Try a shorter file.");
  }

  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
    decoded.getChannelData(i),
  );
  const fullAudio = mixToMono(channels);
  return { buffer: createLayerBuffer(context, fullAudio, 0, loopFrames), fullAudio };
}
