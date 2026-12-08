// Runs one calibration: plays the chirps through the speakers, records them
// through the microphone, then measures how late each one arrived.
import {
  combineClickDelays,
  findClickDelay,
  MIN_MATCH_STRENGTH,
  type CalibrationResult,
} from "./calibration";
import {
  chirpOffsets,
  makeCalibrationTrack,
  makeChirp,
  MAX_DELAY_SECONDS,
} from "./calibrationSignal";
import type { RecordedTake } from "./TakeRecorder";
import type { TakeRecorder } from "./TakeRecorder";

/** Time to get the recording going before the chirps start. */
const START_DELAY_SECONDS = 0.3;

export interface CalibrationRun {
  result: CalibrationResult;
  /** How many chirps were heard clearly enough to use. */
  clicksFound: number;
  clicksPlayed: number;
}

/**
 * Measures each chirp's delay in a finished take. `playedAt` is the
 * AudioContext time the calibration track started.
 */
export function measureTake(take: RecordedTake, playedAt: number): CalibrationRun {
  const rate = take.sampleRate;
  const chirp = makeChirp(rate);
  const maxDelay = Math.round(MAX_DELAY_SECONDS * rate);
  const offsets = chirpOffsets();
  const delays: number[] = [];
  for (const offset of offsets) {
    // Where the chirp would be in the take if sound travelled instantly.
    const expectedStart = Math.round((playedAt + offset - take.firstSampleTime) * rate);
    const match = findClickDelay(take.samples, chirp, expectedStart, maxDelay);
    if (match.strength >= MIN_MATCH_STRENGTH) delays.push(match.delaySamples / rate);
  }
  return {
    result: combineClickDelays(delays),
    clicksFound: delays.length,
    clicksPlayed: offsets.length,
  };
}

export async function runCalibration(
  context: AudioContext,
  recorder: TakeRecorder,
): Promise<CalibrationRun> {
  const samples = makeCalibrationTrack(context.sampleRate);
  const buffer = context.createBuffer(1, samples.length, context.sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);

  const playedAt = context.currentTime + START_DELAY_SECONDS;
  const take = recorder.record(playedAt + buffer.duration);
  source.start(playedAt);
  try {
    return measureTake(await take, playedAt);
  } finally {
    source.disconnect();
  }
}
