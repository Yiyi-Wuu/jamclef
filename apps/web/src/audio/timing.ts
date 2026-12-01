// ─────────────────────────────────────────────────────────────────────────
// YOUR CODE: the timing core of the loop player.
//
// The two functions below are placeholders so the page runs. Replace their
// bodies with your own logic. You can change the signatures too; if you do,
// update LoopPlayer.ts and useLoopPosition.ts to match.
//
// All times are in SECONDS on the AudioContext clock (audioContext.currentTime),
// not Date.now() or performance.now().
//
// Tests for these are in timing.test.ts. They are skipped for now; remove
// ".skip" there when you start.
// ─────────────────────────────────────────────────────────────────────────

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
 *
 * Placeholder: starts right now.
 */
export function chooseStartTime(currentTime: number): number {
  return currentTime;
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
