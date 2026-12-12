// The metronome click: one loop of clicks, one per beat, with a higher click
// on beat 1 of each bar. The player loops it in sync with the mix, so every
// click lands exactly on a beat.
import { beatSeconds } from "@jamclef/shared";
import type { LoopTiming } from "./timing";

const CLICK_SECONDS = 0.03;
const ACCENT_HZ = 1500;
const BEAT_HZ = 1000;
const CLICK_VOLUME = 0.5;

/** Builds `loopFrames` samples of click track at `sampleRate`. */
export function makeClickSamples(
  sampleRate: number,
  loopFrames: number,
  timing: LoopTiming,
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(loopFrames);
  const beatFrames = beatSeconds(timing) * sampleRate;
  const clickFrames = Math.round(CLICK_SECONDS * sampleRate);
  const beats = timing.beatsPerBar * timing.bars;

  for (let beat = 0; beat < beats; beat++) {
    const start = Math.round(beat * beatFrames);
    const hz = beat % timing.beatsPerBar === 0 ? ACCENT_HZ : BEAT_HZ;
    for (let i = 0; i < clickFrames && start + i < loopFrames; i++) {
      // A short sine tone that fades out quickly, so it sounds like a tick.
      const fade = 1 - i / clickFrames;
      out[start + i] = Math.sin((2 * Math.PI * hz * i) / sampleRate) * fade * fade * CLICK_VOLUME;
    }
  }
  return out;
}
