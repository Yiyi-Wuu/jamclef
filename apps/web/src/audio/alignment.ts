// Lines a recorded take up with the loop.
import type { RecordedTake } from "./TakeRecorder";

/**
 * Finds the index in `take.samples` of the sample that belongs at `targetTime`,
 * the AudioContext time of the bar line the take was recorded against.
 * The layer is built from this sample onward, one loop long.
 */
export function findTakeStartSample(take: RecordedTake, targetTime: number): number {
  // Seconds from the first recorded sample to the bar line.
  const secondsToTarget = targetTime - take.firstSampleTime;
  // The player hears the bar line late (output delays) and their playing reaches the
  // recorder late (input delay), so it sits this much later in the take.
  // A latency the browser doesn't report counts as 0.
  const latency = (take.baseLatency ?? 0) + (take.outputLatency ?? 0) + (take.inputLatency ?? 0);
  return Math.round((secondsToTarget + latency) * take.sampleRate);
}
