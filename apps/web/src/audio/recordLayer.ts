// Records one loop-length layer over the playing mix.
//
// Steps:
// 1. Pick the bar line where recording starts, after the chosen count-in
//    (nextBarStart in timing.ts). It can be any bar, not only bar 1, so the
//    wait stays short on long loops.
// 2. Record from now until one loop after that bar line, plus a safety margin.
//    Starting early and ending late means the samples that belong to the
//    loop are always inside the recording, even after latency shifts them.
// 3. Find the sample that lines up with the bar line (alignment.ts), using
//    this microphone's calibrated latency if one was saved.
// 4. Cut exactly one loop from there, then rotate it so the audio played at
//    bar N sits at bar N's place in the layer.
import { findTakeStartSample } from "./alignment";
import { wrapTime } from "./layerOffset";
import { loadLatency } from "./calibrationStore";
import { createLayerBuffer } from "./layerBuffer";
import type { LoopPlayer } from "./LoopPlayer";
import type { TakeRecorder } from "./TakeRecorder";
import { barStartingAt, nextBarStart, type LoopTiming } from "./timing";

/** Extra recording after the loop ends, in seconds. Covers input and output latency. */
export const CAPTURE_MARGIN_SECONDS = 0.5;

export async function recordLayer(
  player: LoopPlayer,
  recorder: TakeRecorder,
  timing: LoopTiming,
  countInBars: number,
  onTargetChosen?: (targetTime: number, startBar: number) => void,
): Promise<AudioBuffer> {
  const startTime = player.startTime;
  if (startTime === null) throw new Error("Start playback before recording");

  const context = player.audioContext;
  const targetTime = nextBarStart(context.currentTime, startTime, timing, countInBars);
  onTargetChosen?.(targetTime, barStartingAt(targetTime, startTime, timing));

  const take = await recorder.record(targetTime + player.loopDuration + CAPTURE_MARGIN_SECONDS);
  const measured = loadLatency(localStorage, recorder.deviceId);
  const start = findTakeStartSample(take, targetTime, measured?.latencySeconds ?? null);

  // Where in the loop the take began, in samples.
  const loopSeconds = wrapTime(targetTime - startTime, player.loopDuration);
  const loopPosition = Math.round(loopSeconds * context.sampleRate) % player.loopFrames;
  return createLayerBuffer(context, take.samples, start, player.loopFrames, loopPosition);
}
