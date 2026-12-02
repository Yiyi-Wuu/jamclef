// Trimming a layer: keeping only part of its audio and silencing the rest.
//
// The trim is stored as a start and end time inside the layer's own audio, in
// seconds. The recorded audio is never changed. The player plays a copy with
// everything outside the trim set to silence.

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
 * Returns a copy of `samples` that is silent outside the trim, with a short
 * fade at each cut. Edges left at the very start or end of the layer get no
 * fade, because the layer loops straight into itself there.
 */
export function applyTrim(
  samples: Float32Array,
  sampleRate: number,
  trim: Trim,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(samples.length);
  const from = Math.max(0, Math.round(trim.start * sampleRate));
  const to = Math.min(samples.length, Math.round(trim.end * sampleRate));
  if (to <= from) return out;
  out.set(samples.subarray(from, to), from);

  const keptFrames = to - from;
  const fadeFrames = Math.min(
    Math.round(TRIM_FADE_SECONDS * sampleRate),
    Math.floor(keptFrames / 2),
  );
  if (fadeFrames === 0) return out;

  for (let i = 0; i < fadeFrames; i++) {
    const gain = i / fadeFrames;
    if (from > 0) out[from + i] = (out[from + i] ?? 0) * gain;
    if (to < samples.length) out[to - 1 - i] = (out[to - 1 - i] ?? 0) * gain;
  }
  return out;
}
