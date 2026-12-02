// Math for moving a layer earlier or later on the timeline.
//
// A layer's offset is how far it has been moved, in seconds. Because the mix
// loops, moving a layer past the end wraps it around to the start, so offsets
// are kept between 0 and the loop length.

/** Wraps any time into [0, loopLength). Works for negative times too. */
export function wrapTime(time: number, loopLength: number): number {
  return ((time % loopLength) + loopLength) % loopLength;
}

/**
 * Which point in a layer's audio should play `elapsed` seconds after the mix
 * started, when the layer has been moved by `offset` seconds.
 */
export function layerPosition(elapsed: number, offset: number, loopLength: number): number {
  return wrapTime(elapsed - offset, loopLength);
}

/**
 * Shows an offset as a move earlier (negative) or later (positive), whichever
 * is shorter. Moving 7.9 s later in an 8 s loop sounds the same as 0.1 s earlier.
 */
export function signedOffset(offset: number, loopLength: number): number {
  const wrapped = wrapTime(offset, loopLength);
  return wrapped > loopLength / 2 ? wrapped - loopLength : wrapped;
}

/** Rounds a time to the nearest whole beat. */
export function snapToBeat(time: number, beatLength: number): number {
  return Math.round(time / beatLength) * beatLength;
}

/** A short label such as "+12 ms", "−1 beat" or "No shift". */
export function formatOffset(offset: number, loopLength: number, beatLength: number): string {
  const signed = signedOffset(offset, loopLength);
  if (Math.abs(signed) < 0.0005) return "No shift";

  const sign = signed > 0 ? "+" : "−";
  const beats = signed / beatLength;
  if (Math.abs(beats - Math.round(beats)) * beatLength < 0.0005) {
    const count = Math.abs(Math.round(beats));
    return `${sign}${count} ${count === 1 ? "beat" : "beats"}`;
  }
  return `${sign}${Math.round(Math.abs(signed) * 1000)} ms`;
}
