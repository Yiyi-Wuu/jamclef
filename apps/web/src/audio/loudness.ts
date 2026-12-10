// Loudness matching: turns each track up or down so tracks start at a similar
// loudness, whatever volume they were recorded at. The worker measures each
// file's loudness in LUFS (EBU R128), the same measure Spotify and YouTube use.
//
// The audio itself isn't changed. The matching gain is applied while playing,
// on top of the volume slider, which then adjusts from the matched level.

/** The loudness every track is matched to, in LUFS. Lower than streaming's
 * usual -14 to leave room, since several tracks play at once. */
export const TARGET_LUFS = -20;
/** Most a quiet track is turned up, in dB, so background noise isn't boosted far. */
export const MAX_BOOST_DB = 6;
/** Most a loud track is turned down, in dB. */
export const MAX_CUT_DB = 20;

/** The gain that brings a track at `lufs` to TARGET_LUFS. 1 when it wasn't measured or is silent. */
export function loudnessGain(lufs: number | null | undefined): number {
  if (lufs === null || lufs === undefined || !Number.isFinite(lufs)) return 1;
  const db = Math.min(MAX_BOOST_DB, Math.max(-MAX_CUT_DB, TARGET_LUFS - lufs));
  return 10 ** (db / 20);
}
