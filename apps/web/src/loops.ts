// The loop the player loads: a new jam's loop made in the browser, or a saved
// jam from a share link.
import type { Layer } from "@jamclef/shared";
import type { LoopTiming } from "./audio/timing";

export interface LoopInfo {
  title: string;
  url: string;
  /** A saved jam's FLAC copy of the loop, once the worker has made it. */
  flacUrl?: string | null;
  /** The loop's measured loudness, for loudness matching. */
  loudnessLufs?: number | null;
  timing: LoopTiming;
  /** For a jam opened from a share link: its id, owner and saved layers. */
  jamId?: string;
  ownerId?: string;
  isPublic?: boolean;
  isHidden?: boolean;
  layers?: Layer[];
}
