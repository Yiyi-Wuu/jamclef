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

/** Wraps one loop of samples in an AudioBuffer the player can use. */
export function createLayerBuffer(
  context: BaseAudioContext,
  samples: Float32Array,
  start: number,
  loopFrames: number,
): AudioBuffer {
  const buffer = context.createBuffer(1, loopFrames, context.sampleRate);
  buffer.copyToChannel(cutLoop(samples, start, loopFrames), 0);
  return buffer;
}
