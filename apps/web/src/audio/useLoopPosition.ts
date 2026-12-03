// React hook: while the loop plays, asks getLoopPosition() where the loop
// is on every screen refresh (about 60 times a second) and returns the answer.
// The page only re-renders when the bar, beat or whole second changes.
import { useEffect, useState } from "react";
import type { LoopPlayer } from "./LoopPlayer";
import { getLoopPosition, type LoopPosition, type LoopTiming } from "./timing";

export interface LoopProgress {
  position: LoopPosition;
  /** Whole seconds since the sound started, for the "playing for" timer. */
  elapsedSeconds: number;
}

export function useLoopPosition(
  player: LoopPlayer | null,
  timing: LoopTiming,
  playing: boolean,
): LoopProgress | null {
  const [progress, setProgress] = useState<LoopProgress | null>(null);

  useEffect(() => {
    if (!player || !playing) return;

    let frame = 0;
    const tick = () => {
      const startTime = player.startTime;
      const soundStart = player.soundStartTime;
      const now = player.currentTime;
      // Wait until the sound has actually started (it's scheduled slightly ahead).
      if (startTime !== null && soundStart !== null && now >= soundStart) {
        const position = getLoopPosition(now, startTime, timing);
        const elapsedSeconds = Math.floor(now - soundStart);
        setProgress((previous) =>
          previous &&
          previous.position.bar === position.bar &&
          previous.position.beat === position.beat &&
          previous.elapsedSeconds === elapsedSeconds
            ? previous
            : { position, elapsedSeconds },
        );
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [player, timing, playing]);

  return playing ? progress : null;
}
