// Timing core of the loop player: when playback starts, and where the loop is.
//
// All times are in seconds on the AudioContext clock (audioContext.currentTime),
// not Date.now() or performance.now(), because the audio clock is what the
// sound hardware actually follows.
import { beatSeconds } from "@jamclef/shared";
import type { TimingFacts } from "@jamclef/shared";

/** Musical facts about a loop: tempo and time signature (see TimingFacts). */
export type LoopTiming = TimingFacts;

/** Where the loop is right now. Both numbers start at 1. */
export interface LoopPosition {
  bar: number;
  beat: number;
}

/**
 * Picks the AudioContext time at which the loop should start playing.
 * Called when the user presses Play.
 */
const START_DELAY_SECONDS = 0.08;
export function chooseStartTime(currentTime: number): number {
  return currentTime + START_DELAY_SECONDS;
}

/**
 * Returns the AudioContext time recording should start: the first bar line at
 * least `countInBars` bars after `time`, for a loop that started at `startTime`.
 * Starting at any bar line, not only bar 1, keeps the wait short on long
 * loops: it is always between the count-in and the count-in plus one bar.
 */
export function nextBarStart(
  time: number,
  startTime: number,
  timing: LoopTiming,
  countInBars: number,
): number {
  const barLength = barSeconds(timing);
  const earliest = time + countInBars * barLength;
  // The tiny allowance stops rounding error from skipping a bar line that
  // `earliest` lands exactly on.
  const barsAhead = Math.max(0, Math.ceil((earliest - startTime) / barLength - 1e-9));
  return startTime + barsAhead * barLength;
}

/** Which bar of the loop (starting at 1) begins at a bar line returned by nextBarStart. */
export function barStartingAt(barLineTime: number, startTime: number, timing: LoopTiming): number {
  const barLength = barSeconds(timing);
  const barsPassed = Math.round((barLineTime - startTime) / barLength);
  return (((barsPassed % timing.bars) + timing.bars) % timing.bars) + 1;
}

/** Length of one bar in seconds. */
export function barSeconds(timing: LoopTiming): number {
  return beatSeconds(timing) * timing.beatsPerBar;
}

/**
 * Works out which bar and beat the loop is on at `time`,
 * given that bar 1 first played at `startTime`.
 * Before `startTime` (a count-in that plays the loop's last bars), it counts
 * back from the end of the loop.
 * The page calls this about 60 times a second to drive the metronome.
 *
 * How: count the beats played since the start, then split that count into
 * bars and beats. The bar wraps around when the loop repeats. A beat is one
 * `beatUnit` note, so 6/8 counts six eighth notes a bar.
 */
export function getLoopPosition(time: number, startTime: number, timing: LoopTiming): LoopPosition {
  const beatsPerLoop = timing.beatsPerBar * timing.bars;
  const beatsPassed = (time - startTime) / beatSeconds(timing);
  // Wrap into one loop. The double % also handles negative times.
  const beatInLoop = ((beatsPassed % beatsPerLoop) + beatsPerLoop) % beatsPerLoop;

  return {
    bar: Math.floor(beatInLoop / timing.beatsPerBar) + 1,
    beat: Math.floor(beatInLoop % timing.beatsPerBar) + 1,
  };
}
