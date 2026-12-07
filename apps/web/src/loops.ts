// The loop the player loads: a new jam's loop made in the browser, or a saved
// jam from a share link.
import type { Layer } from "@jamclef/shared";
import type { LoopTiming } from "./audio/timing";

export interface LoopInfo {
  title: string;
  url: string;
  timing: LoopTiming;
  /** For a jam opened from a share link: its id, owner and saved layers. */
  jamId?: string;
  ownerId?: string;
  isPublic?: boolean;
  isHidden?: boolean;
  layers?: Layer[];
}
