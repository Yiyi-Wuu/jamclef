// The loop the player loads: the built-in sample on the home page, or a saved
// jam from a share link. The sample file is made by scripts/generate-sample-loop.mjs.
import type { Layer } from "@jamclef/shared";
import type { LoopTiming } from "./audio/timing";

export interface LoopInfo {
  title: string;
  url: string;
  timing: LoopTiming;
  /** Saved layers to add on top, for a jam opened from a share link. */
  layers?: Layer[];
}

export const SAMPLE_LOOP: LoopInfo = {
  title: "Sample beat",
  url: "/loops/sample-120bpm-4bars.wav",
  timing: { bpm: 120, beatsPerBar: 4, bars: 4 },
};
