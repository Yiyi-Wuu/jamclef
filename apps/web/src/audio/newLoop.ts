// Building the loop for a new jam: silence, a generated beat, or an uploaded
// file cut or padded to exactly the loop's length.
import { loopSeconds } from "@jamclef/shared";
import type { LoopTiming } from "./timing";

/** Sample rate for loops made in the browser. */
export const NEW_LOOP_SAMPLE_RATE = 48000;

/** How many samples one loop lasts at `sampleRate`. */
export function loopFramesFor(timing: LoopTiming, sampleRate: number): number {
  return Math.round(loopSeconds(timing) * sampleRate);
}

/** One loop of silence, for a jam that starts with only the click. */
export function silentLoop(timing: LoopTiming, sampleRate = NEW_LOOP_SAMPLE_RATE): Float32Array {
  return new Float32Array(loopFramesFor(timing, sampleRate));
}

/**
 * Cuts each channel to `frames` samples, or pads it with silence. A loop has
 * to be exactly one loop long, or it would drift against the beat.
 */
export function fitToLength(channels: Float32Array[], frames: number): Float32Array[] {
  return channels.map((channel) => {
    const fitted = new Float32Array(frames);
    fitted.set(channel.subarray(0, frames));
    return fitted;
  });
}
