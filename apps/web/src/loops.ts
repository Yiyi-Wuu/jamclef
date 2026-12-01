// The loop the player loads. Later this will come from the API instead.
// The file is made by scripts/generate-sample-loop.mjs.
import type { LoopTiming } from "./audio/timing";

export interface LoopInfo {
  title: string;
  url: string;
  timing: LoopTiming;
}

export const SAMPLE_LOOP: LoopInfo = {
  title: "Sample beat",
  url: "/loops/sample-120bpm-4bars.wav",
  timing: { bpm: 120, beatsPerBar: 4, bars: 4 },
};
