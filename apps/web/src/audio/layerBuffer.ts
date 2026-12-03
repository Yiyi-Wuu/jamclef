// Cuts a recorded take down to exactly one loop.

/**
 * Copies `length` samples starting at `start`. Any part that falls outside
 * the recording (before its first sample or after its last) becomes silence,
 * so the result is always exactly `length` samples long.
 */
export function cutLoop(
  samples: Float32Array,
  start: number,
  length: number,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  const from = Math.max(0, start);
  const to = Math.min(samples.length, start + length);
  if (to > from) out.set(samples.subarray(from, to), from - start);
  return out;
}

/**
 * Moves every sample `shift` places later, wrapping the end round to the
 * start. A take that began at bar 3 is rotated so its bar 3 audio lands at
 * bar 3's place in the loop.
 */
export function rotateLater(samples: Float32Array, shift: number): Float32Array<ArrayBuffer> {
  const length = samples.length;
  const out = new Float32Array(length);
  if (length === 0) return out;
  const by = ((shift % length) + length) % length;
  out.set(samples.subarray(0, length - by), by);
  out.set(samples.subarray(length - by), 0);
  return out;
}

/**
 * Wraps one loop of samples in an AudioBuffer the player can use.
 * `loopPosition` is where in the loop the take began, in samples (0 for bar 1).
 */
export function createLayerBuffer(
  context: BaseAudioContext,
  samples: Float32Array,
  start: number,
  loopFrames: number,
  loopPosition = 0,
): AudioBuffer {
  const buffer = context.createBuffer(1, loopFrames, context.sampleRate);
  buffer.copyToChannel(rotateLater(cutLoop(samples, start, loopFrames), loopPosition), 0);
  return buffer;
}
