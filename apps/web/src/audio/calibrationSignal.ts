// The test sound for latency calibration, and when each copy of it plays.
//
// The sound is a "chirp": a quick sweep from a low to a high pitch. A plain
// beep repeats the same wave shape over and over, so a recording of it
// matches itself at many slightly different delays. A sweep only matches
// itself at one delay, which gives one sharp, clear answer.

/** How long one chirp lasts. */
export const CHIRP_SECONDS = 0.01;
const CHIRP_FROM_HZ = 500;
const CHIRP_TO_HZ = 5000;
const CHIRP_VOLUME = 0.8;

/** How many chirps one calibration plays. */
export const CALIBRATION_CLICKS = 8;
/** Time between chirps. Longer than the largest delay searched, so chirps never overlap. */
export const CLICK_INTERVAL_SECONDS = 0.5;
/** The largest round-trip delay the search looks for. */
export const MAX_DELAY_SECONDS = 0.3;
/** Silence before the first chirp, so the recording is running when it plays. */
export const LEAD_IN_SECONDS = 0.5;

/** One chirp at `sampleRate`, fading in and out so it starts and stops without a pop. */
export function makeChirp(sampleRate: number): Float32Array<ArrayBuffer> {
  const length = Math.round(CHIRP_SECONDS * sampleRate);
  const out = new Float32Array(length);
  const sweepRate = (CHIRP_TO_HZ - CHIRP_FROM_HZ) / CHIRP_SECONDS;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Phase of a sweep whose pitch rises in a straight line.
    const phase = 2 * Math.PI * (CHIRP_FROM_HZ * t + (sweepRate * t * t) / 2);
    const fade = Math.sin((Math.PI * i) / (length - 1));
    out[i] = Math.sin(phase) * fade * CHIRP_VOLUME;
  }
  return out;
}

/** Seconds after the start of playback at which each chirp plays. */
export function chirpOffsets(): number[] {
  return Array.from(
    { length: CALIBRATION_CLICKS },
    (_, i) => LEAD_IN_SECONDS + i * CLICK_INTERVAL_SECONDS,
  );
}

/** The whole calibration track: every chirp at its offset, with room after the last. */
export function makeCalibrationTrack(sampleRate: number): Float32Array<ArrayBuffer> {
  const chirp = makeChirp(sampleRate);
  const offsets = chirpOffsets();
  const last = offsets[offsets.length - 1] ?? 0;
  const out = new Float32Array(Math.round((last + MAX_DELAY_SECONDS + 0.2) * sampleRate));
  for (const offset of offsets) out.set(chirp, Math.round(offset * sampleRate));
  return out;
}
