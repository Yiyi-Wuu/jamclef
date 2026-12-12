// Turns a slice of audio into a level for a track's meter, from 0 (silent)
// to 1 (full scale).
//
// The level is the slice's RMS (its average power) in decibels, spread over
// METER_FLOOR_DB..0 dB, because hearing is logarithmic: a meter that's linear
// in amplitude barely moves for quiet sounds.

/** The quietest level the meter shows, in dB. Anything below reads as 0. */
export const METER_FLOOR_DB = -48;

export function meterLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  if (rms === 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, 1 - db / METER_FLOOR_DB));
}
