// Latency calibration: measuring how long sound takes to go out of the
// speakers, into the microphone, and back into the app.
//
// The app plays CALIBRATION_CLICKS chirps and records them. For each one,
// findClickDelay compares the chirp's shape against the recording
// (cross-correlation) to find how late it arrived. combineClickDelays then
// turns those delays into one latency, or explains why the measurement
// can't be trusted.

/** Where one chirp was found in the recording. */
export interface ClickMatch {
  /** Samples between where the chirp was played and where it was heard. */
  delaySamples: number;
  /**
   * How closely the recording matches the chirp at that delay, from 0 (no
   * match) to 1 (a perfect copy at any volume). Upside-down copies count as
   * matches too.
   */
  strength: number;
}

/** Matches weaker than this are treated as missed chirps. */
export const MIN_MATCH_STRENGTH = 0.3;
/** How many chirps must be found for a measurement to count. */
export const MIN_GOOD_CLICKS = 5;
/** The most the delays may disagree (median distance from their median) and still count. */
export const MAX_SPREAD_SECONDS = 0.002;

export type CalibrationResult =
  | {
      ok: true;
      /** The round-trip latency to use. */
      latencySeconds: number;
      /** How much the delays disagreed: median distance from their median. */
      spreadSeconds: number;
    }
  | { ok: false; reason: "too-few-clicks" | "inconsistent" };

/**
 * Finds `click` in `recording`, starting the search at `expectedStart` (the
 * sample where it would be with no latency) and trying every delay from 0 to
 * `maxDelaySamples`. Delays that would run past the end of the recording are
 * skipped.
 */
export function findClickDelay(
  recording: Float32Array,
  click: Float32Array,
  expectedStart: number,
  maxDelaySamples: number,
): ClickMatch {
  const clickEnergy = energyOf(click, 0, click.length);
  let best: ClickMatch = { delaySamples: 0, strength: 0 };
  let bestScore = -1;

  for (let delay = 0; delay <= maxDelaySamples; delay++) {
    const start = expectedStart + delay;
    if (start < 0) continue;
    if (start + click.length > recording.length) break;

    // How much the recording at this delay looks like the click. The sign is
    // dropped so an upside-down copy scores as high as an upright one.
    const score = Math.abs(dotProduct(recording, click, start));
    // The loudest match wins, so a quieter echo after the click loses to it.
    if (score > bestScore) {
      bestScore = score;
      const windowEnergy = energyOf(recording, start, click.length);
      best = {
        delaySamples: delay,
        // Dividing by both energies scales the score to 0–1 whatever the volume.
        strength: windowEnergy > 0 ? score / Math.sqrt(clickEnergy * windowEnergy) : 0,
      };
    }
  }
  return best;
}

/** Sum of recording[start + i] × click[i] across the click. */
function dotProduct(recording: Float32Array, click: Float32Array, start: number): number {
  let sum = 0;
  for (let i = 0; i < click.length; i++) sum += (recording[start + i] ?? 0) * (click[i] ?? 0);
  return sum;
}

/** Sum of the squared samples in `length` samples of `samples` from `start`. */
function energyOf(samples: Float32Array, start: number, length: number): number {
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const value = samples[start + i] ?? 0;
    sum += value * value;
  }
  return sum;
}

/** The middle value, or the average of the middle two. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * Turns the delays (in seconds) of the chirps that were found into one latency.
 * Uses the median, so one bad measurement can't pull the answer off.
 */
export function combineClickDelays(delaysSeconds: number[]): CalibrationResult {
  if (delaysSeconds.length < MIN_GOOD_CLICKS) return { ok: false, reason: "too-few-clicks" };
  const latencySeconds = median(delaysSeconds);
  // The typical distance from the median. Like the median itself, one stray
  // value barely moves it.
  const spreadSeconds = median(delaysSeconds.map((delay) => Math.abs(delay - latencySeconds)));
  if (spreadSeconds > MAX_SPREAD_SECONDS) return { ok: false, reason: "inconsistent" };
  return { ok: true, latencySeconds, spreadSeconds };
}
