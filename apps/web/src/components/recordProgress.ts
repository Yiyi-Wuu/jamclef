// Works out what the record panel shows at a given moment of a take:
// a count-in before bar 1, then how far through the loop the recording is.
import type { LoopTiming } from "../audio/timing";

export type RecordProgress =
  | { phase: "count-in"; beatsLeft: number }
  | {
      phase: "recording";
      /** The bar being recorded, starting at 1. */
      bar: number;
      /** Seconds recorded since bar 1. */
      elapsed: number;
      /** How much of the loop is recorded, from 0 to 1. */
      fraction: number;
    };

/**
 * @param now AudioContext time.
 * @param targetTime AudioContext time of the bar 1 the take starts at.
 * @param loopDuration Length of one loop in seconds.
 */
export function getRecordProgress(
  now: number,
  targetTime: number,
  loopDuration: number,
  timing: LoopTiming,
): RecordProgress {
  const beatSeconds = 60 / timing.bpm;

  if (now < targetTime) {
    return { phase: "count-in", beatsLeft: Math.ceil((targetTime - now) / beatSeconds) };
  }

  const elapsed = Math.min(now - targetTime, loopDuration);
  const barSeconds = beatSeconds * timing.beatsPerBar;
  return {
    phase: "recording",
    bar: Math.min(Math.floor(elapsed / barSeconds) + 1, timing.bars),
    elapsed,
    fraction: loopDuration > 0 ? elapsed / loopDuration : 1,
  };
}
