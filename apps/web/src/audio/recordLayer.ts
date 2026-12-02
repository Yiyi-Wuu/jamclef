// Records one loop-length layer over the playing mix.
//
// Steps:
// 1. Pick the next bar 1 as the target (nextLoopStart in timing.ts).
// 2. Record from now until one loop after the target, plus a safety margin.
//    Starting early and ending late means the samples that belong to the
//    loop are always inside the recording, even after latency shifts them.
// 3. Find the sample that lines up with the target (alignment.ts).
// 4. Cut exactly one loop from there.
import { findTakeStartSample } from "./alignment";
import { createLayerBuffer } from "./layerBuffer";
import type { LoopPlayer } from "./LoopPlayer";
import type { TakeRecorder } from "./TakeRecorder";
import { nextLoopStart, type LoopTiming } from "./timing";

/** Extra recording after the loop ends, in seconds. Covers input and output latency. */
export const CAPTURE_MARGIN_SECONDS = 0.5;

export async function recordLayer(
  player: LoopPlayer,
  recorder: TakeRecorder,
  timing: LoopTiming,
  onTargetChosen?: (targetTime: number) => void,
): Promise<AudioBuffer> {
  const startTime = player.startTime;
  if (startTime === null) throw new Error("Start playback before recording");

  const context = player.audioContext;
  const targetTime = nextLoopStart(context.currentTime, startTime, timing);
  onTargetChosen?.(targetTime);

  const take = await recorder.record(targetTime + player.loopDuration + CAPTURE_MARGIN_SECONDS);
  const start = findTakeStartSample(take, targetTime);
  return createLayerBuffer(context, take.samples, start, player.loopFrames);
}
