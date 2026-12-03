// Shown while a take is in progress: a count-in before recording starts, then a progress
// bar across the loop with buttons to stop early or throw the take away.
import { useEffect, useState } from "react";
import type { LoopTiming } from "../audio/timing";
import { getRecordProgress } from "./recordProgress";

interface RecordPanelProps {
  /** Reads the AudioContext clock. */
  getTime: () => number;
  /** AudioContext time of the bar line the take starts at. */
  targetTime: number;
  /** The bar of the loop recording starts at. */
  startBar: number;
  loopDuration: number;
  timing: LoopTiming;
  onStopAndKeep: () => void;
  onDiscard: () => void;
}

export function RecordPanel({
  getTime,
  targetTime,
  startBar,
  loopDuration,
  timing,
  onStopAndKeep,
  onDiscard,
}: RecordPanelProps) {
  const [now, setNow] = useState(getTime);

  // Redraw on every screen refresh so the progress bar moves smoothly.
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      setNow(getTime());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [getTime]);

  const progress = getRecordProgress(now, targetTime, loopDuration, timing, startBar);

  if (progress.phase === "count-in") {
    return (
      <div className="record-panel">
        <p className="record-panel-label">{`Recording starts at bar ${startBar} in`}</p>
        <p className="count-in" aria-live="assertive">
          {progress.beatsLeft}
        </p>
        <div className="record-panel-actions">
          <button type="button" className="record-button" onClick={onDiscard}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const percent = Math.round(progress.fraction * 100);
  return (
    <div className="record-panel is-recording">
      <p className="record-panel-label">
        <span className="rec-dot" aria-hidden="true" />
        {`Recording · Bar ${progress.bar} of ${timing.bars}`}
      </p>
      <div
        className="record-progress"
        role="progressbar"
        aria-label="Recording progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="record-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="record-panel-time">
        {`${progress.elapsed.toFixed(1)} / ${loopDuration.toFixed(1)} s`}
      </p>
      <div className="record-panel-actions">
        <button type="button" className="record-button is-active" onClick={onStopAndKeep}>
          Stop &amp; keep
        </button>
        <button type="button" className="record-button" onClick={onDiscard}>
          Discard
        </button>
      </div>
    </div>
  );
}
