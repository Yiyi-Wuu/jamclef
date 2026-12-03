// For an uploaded layer: the whole file as a thin waveform, with a box marking
// the loop-long part that plays.
// - Drag the box along the file to choose the part. Click outside the box to
//   jump it there. The box can hang off either end of the file: that part of
//   the loop is silent. It's drawn cut off at the strip's edges.
// - Arrow keys move it by 0.1 s, Shift + arrow by 1 s. Home jumps to the
//   file's start, End to the last whole loop of it. Double-click goes back to
//   the start.
// While dragging, `onPreview` reports the position so the lane can show it;
// the sound changes when the drag ends.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import {
  audioStartRange,
  clampAudioStart,
  dragWindowStart,
  formatFileTime,
  latestAudioStart,
} from "../audio/uploadLayer";
import { computePeaks } from "./waveform";
import { prepareCanvas, useElementSize } from "./useElementSize";

const PEAK_COLUMNS = 1024;
const SMALL_STEP_SECONDS = 0.1;
const BIG_STEP_SECONDS = 1;

interface FileStripProps {
  name: string;
  fullAudio: Float32Array;
  sampleRate: number;
  loopFrames: number;
  /** Where the playing part starts in the file, in seconds. */
  audioStart: number;
  onPreview: (seconds: number | null) => void;
  onChange: (seconds: number) => void;
}

export function FileStrip({
  name,
  fullAudio,
  sampleRate,
  loopFrames,
  audioStart,
  onPreview,
  onChange,
}: FileStripProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(canvasRef);
  const dragRef = useRef<{ grabOffset: number; width: number; left: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);

  const peaks = useMemo(() => computePeaks([fullAudio], PEAK_COLUMNS), [fullAudio]);
  const fileSeconds = fullAudio.length / sampleRate;
  const loopSeconds = loopFrames / sampleRate;
  const range = audioStartRange(fileSeconds, loopSeconds);
  const lastWholeLoop = latestAudioStart(fullAudio.length, loopFrames, sampleRate);
  const shown = draft ?? audioStart;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const ctx = prepareCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    const styles = getComputedStyle(canvas);
    const accent = styles.getPropertyValue("--accent");
    const muted = styles.getPropertyValue("--text-muted");

    // The box, cut off at the strip's edges, and never thinner than 4 px.
    const toX = (time: number) =>
      Math.min(Math.max(0, (time / fileSeconds) * size.width), size.width);
    let boxLeft = toX(shown);
    const boxRight = Math.max(toX(shown + loopSeconds), Math.min(size.width, boxLeft + 4));
    boxLeft = Math.min(boxLeft, boxRight - 4);
    const boxWidth = boxRight - boxLeft;

    // The box behind the waveform.
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.15;
    ctx.fillRect(boxLeft, 0, boxWidth, size.height);

    // The whole file: bright inside the box, faded outside.
    const middle = size.height / 2;
    for (let x = 0; x < size.width; x++) {
      const peak = peaks[Math.floor((x / size.width) * peaks.length)] ?? 0;
      const half = Math.max(0.5, peak * middle * 0.9);
      const inside = x >= boxLeft && x < boxLeft + boxWidth;
      ctx.fillStyle = inside ? accent : muted;
      ctx.globalAlpha = inside ? 1 : 0.5;
      ctx.fillRect(x, middle - half, 1, half * 2);
    }

    // The box's outline.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(boxLeft + 1, 1, boxWidth - 2, size.height - 2);
  }, [peaks, shown, size, fileSeconds, loopSeconds]);

  function update(next: number | null) {
    setDraft(next);
    onPreview(next);
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    const time = ((event.clientX - rect.left) / rect.width) * fileSeconds;
    const insideBox = time >= audioStart && time < audioStart + loopSeconds;
    // Grabbing the box keeps the grabbed point under the pointer. Clicking
    // outside it starts the box where you clicked.
    const grabOffset = insideBox ? time - audioStart : 0;
    dragRef.current = { grabOffset, width: rect.width, left: rect.left };
    update(dragWindowStart(time, grabOffset, range));
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const time = ((event.clientX - drag.left) / drag.width) * fileSeconds;
    update(dragWindowStart(time, drag.grabOffset, range));
  }

  function onPointerUp() {
    if (!dragRef.current) return;
    dragRef.current = null;
    commit(draft);
    update(null);
  }

  /** Sends a new start, unless it's where the box already is. */
  function commit(next: number | null) {
    if (next === null) return;
    const start = clampAudioStart(next, range);
    if (start !== audioStart) onChange(start);
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const step = event.shiftKey ? BIG_STEP_SECONDS : SMALL_STEP_SECONDS;
    let next: number;
    if (event.key === "ArrowRight") next = audioStart + step;
    else if (event.key === "ArrowLeft") next = audioStart - step;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = lastWholeLoop;
    else return;
    event.preventDefault();
    commit(next);
  }

  // Only the part of the file that's in the box is listed.
  const playing = `Playing ${formatFileTime(Math.max(0, shown))}–${formatFileTime(Math.min(fileSeconds, shown + loopSeconds))} of ${formatFileTime(fileSeconds)}`;

  return (
    <div className="file-strip">
      <canvas
        ref={canvasRef}
        className="file-strip-canvas"
        tabIndex={0}
        role="slider"
        aria-label={`${name}: part of the file that plays`}
        aria-valuemin={Math.round(range.earliest * 10) / 10}
        aria-valuemax={Math.round(range.latest * 10) / 10}
        aria-valuenow={Math.round(shown * 10) / 10}
        aria-valuetext={playing}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => commit(0)}
        onKeyDown={onKeyDown}
      />
      <p className="file-strip-label">{playing}</p>
    </div>
  );
}
