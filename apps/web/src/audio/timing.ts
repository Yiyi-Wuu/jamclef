// Timing core of the loop player: when playback starts, and where the loop is.
//
// All times are in seconds on the AudioContext clock (audioContext.currentTime),
// not Date.now() or performance.now(), because the audio clock is what the
// sound hardware actually follows.

/** Musical facts about a loop. */
export interface LoopTiming {
  bpm: number;
  beatsPerBar: number;
  bars: number;
}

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
 * Works out which bar and beat the loop is on at `time`,
 * given that playback started at `startTime`.
 * The page calls this about 60 times a second to drive the metronome.
 *
 * How: count the beats played since the start, then split that count into
 * bars and beats. The bar wraps around when the loop repeats.
 */
export function getLoopPosition(time: number, startTime: number, timing: LoopTiming): LoopPosition {
  if (time < startTime) return { bar: 1, beat: 1 };

  const beatsPassed = ((time - startTime) * timing.bpm) / 60;

  return {
    bar: (Math.floor(beatsPassed / timing.beatsPerBar) % timing.bars) + 1,
    beat: Math.floor(beatsPassed % timing.beatsPerBar) + 1,
  };
}
