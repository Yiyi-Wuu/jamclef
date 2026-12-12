// Works out what the record panel shows at a given moment of a take:
// a count-in before recording starts, then how far through the loop it is.
import { beatSeconds } from "@jamclef/shared";
import type { LoopTiming } from "../audio/timing";

export type RecordProgress =
  | { phase: "count-in"; beatsLeft: number }
  | {
      phase: "recording";
      /** The bar of the loop being recorded, starting at 1. */
      bar: number;
      /** Seconds recorded since the take started. */
      elapsed: number;
      /** How much of the loop is recorded, from 0 to 1. */
      fraction: number;
    };

/**
 * @param now AudioContext time.
 * @param targetTime AudioContext time of the bar line the take starts at.
 * @param loopDuration Length of one loop in seconds.
 * @param startBar The bar of the loop the take starts at (1 = the loop's first bar).
 */
export function getRecordProgress(
  now: number,
  targetTime: number,
  loopDuration: number,
  timing: LoopTiming,
  startBar = 1,
): RecordProgress {
  const beatLength = beatSeconds(timing);

  if (now < targetTime) {
    return { phase: "count-in", beatsLeft: Math.ceil((targetTime - now) / beatLength) };
  }

  const elapsed = Math.min(now - targetTime, loopDuration);
  const barSeconds = beatLength * timing.beatsPerBar;
  // Bars finished so far, kept on the last bar once the take is over.
  const barsDone = Math.min(Math.floor(elapsed / barSeconds), timing.bars - 1);
  return {
    phase: "recording",
    bar: ((startBar - 1 + barsDone) % timing.bars) + 1,
    elapsed,
    fraction: loopDuration > 0 ? elapsed / loopDuration : 1,
  };
}
