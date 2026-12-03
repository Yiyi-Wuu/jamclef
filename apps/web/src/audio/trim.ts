// Trimming a layer: keeping only part of its audio and silencing the rest.
//
// The trim is stored as a start and end time inside the layer's own audio, in
// seconds on the loop's timeline: a window that stays put when the layer's
// audio is moved. The recorded audio is never changed. The player plays a copy
// built by renderClip, with the audio moved and everything outside the window
// set to silence.

/** The shortest part of a layer that can be kept. */
export const MIN_TRIM_SECONDS = 0.05;

/** Fade length at a trimmed edge. Cutting sound off instantly makes a click. */
export const TRIM_FADE_SECONDS = 0.005;

export interface Trim {
  start: number;
  end: number;
}

/** Keeps a trim inside the layer and at least MIN_TRIM_SECONDS long. */
export function clampTrim(start: number, end: number, length: number): Trim {
  const safeStart = Math.min(Math.max(0, start), length - MIN_TRIM_SECONDS);
  const safeEnd = Math.max(Math.min(length, end), safeStart + MIN_TRIM_SECONDS);
  return { start: safeStart, end: safeEnd };
}

/** True when any part of the layer has been cut. */
export function isTrimmed(trim: Trim, length: number): boolean {
  return trim.start > 0 || trim.end < length;
}

/**
 * Builds what a layer plays: its audio rotated later by `offset` seconds
 * (what goes past the loop's end comes round to the start, because the layer
 * loops), then silent outside the trim. The trim is a window on the loop's
 * timeline, so it stays put while the audio rotates underneath it. Each edge
 * of the window gets a short fade, except at the loop's own start and end,
 * where the layer simply loops into itself.
 */
export function renderClip(
  samples: Float32Array,
  sampleRate: number,
  trim: Trim,
  offset = 0,
): Float32Array<ArrayBuffer> {
  const length = samples.length;
  const out = new Float32Array(length);
  if (length === 0) return out;
  const shift = ((Math.round(offset * sampleRate) % length) + length) % length;
  const from = Math.max(0, Math.round(trim.start * sampleRate));
  const to = Math.min(length, Math.round(trim.end * sampleRate));
  if (to <= from) return out;

  // Position p in the loop plays the layer's sample p - shift, wrapped round.
  for (let p = from; p < to; p++) {
    out[p] = samples[(p - shift + length) % length] ?? 0;
  }

  const fadeFrames = Math.min(
    Math.round(TRIM_FADE_SECONDS * sampleRate),
    Math.floor((to - from) / 2),
  );
  for (let i = 0; i < fadeFrames; i++) {
    const gain = i / fadeFrames;
    if (from > 0) out[from + i] = (out[from + i] ?? 0) * gain;
    if (to < length) out[to - 1 - i] = (out[to - 1 - i] ?? 0) * gain;
  }
  return out;
}
