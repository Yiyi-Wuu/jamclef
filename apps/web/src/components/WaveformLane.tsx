// One track's waveform across one loop, with bar and beat lines.
//
// For a movable layer:
// - Drag the middle left or right to move it earlier or later.
// - Drag either trim edge (the bright lines) to cut the layer shorter. The cut
//   part is drawn faded and plays as silence.
// - Hold Shift while dragging to snap to beats.
// - Arrow keys nudge the position by 5 ms; Shift + arrow moves by one beat.
// - Double-click a trim edge to undo that trim, or the middle (or press Home)
//   to put the layer back where it was recorded.
// While dragging only the drawing changes. The sound changes when the drag
// ends, so the audio doesn't restart on every mouse movement.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { formatOffset, signedOffset, snapToBeat, wrapTime } from "../audio/layerOffset";
import type { LoopTiming } from "../audio/timing";
import { clampTrim, type Trim } from "../audio/trim";
import { computePeaks } from "./waveform";

const PEAK_COLUMNS = 1024;
const NUDGE_SECONDS = 0.005;
/** How close to a trim edge, in pixels, counts as grabbing it. */
const EDGE_GRAB_PX = 6;
const CUT_ALPHA = 0.25;

type DragKind = "move" | "trim-start" | "trim-end";

interface WaveformLaneProps {
  name: string;
  buffer: AudioBuffer;
  /** Current offset in seconds, from 0 up to the loop length. */
  offset: number;
  trimStart: number;
  trimEnd: number;
  loopDuration: number;
  timing: LoopTiming;
  /** Called with the new offset when a move finishes. Leave out to make the lane fixed. */
  onOffsetChange?: (offset: number) => void;
  /** Called with the new trim when a trim drag finishes. */
  onTrimChange?: (start: number, end: number) => void;
}

function readChannels(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
}

export function WaveformLane({
  name,
  buffer,
  offset,
  trimStart,
  trimEnd,
  loopDuration,
  timing,
  onOffsetChange,
  onTrimChange,
}: WaveformLaneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ kind: DragKind; startX: number; width: number } | null>(null);
  const [draftOffset, setDraftOffset] = useState<number | null>(null);
  const [draftTrim, setDraftTrim] = useState<Trim | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const peaks = useMemo(() => computePeaks(readChannels(buffer), PEAK_COLUMNS), [buffer]);
  const beatLength = 60 / timing.bpm;
  const beatsPerLoop = timing.beatsPerBar * timing.bars;
  const shownOffset = draftOffset ?? offset;
  const shownTrim = draftTrim ?? { start: trimStart, end: trimEnd };
  const movable = onOffsetChange !== undefined;
  const trimmable = onTrimChange !== undefined;

  // Track the canvas size so the drawing stays sharp when the page resizes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || size.width === 0) return;

    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const styles = getComputedStyle(canvas);
    const gridColor = styles.getPropertyValue("--border");
    const barColor = styles.getPropertyValue("--text-muted");
    const waveColor = styles.getPropertyValue(movable ? "--accent" : "--text-muted");

    // Beat lines, with a stronger line at the start of each bar.
    for (let beat = 1; beat < beatsPerLoop; beat++) {
      const x = Math.round((beat / beatsPerLoop) * size.width) + 0.5;
      const isBar = beat % timing.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? barColor : gridColor;
      ctx.globalAlpha = isBar ? 0.6 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.height);
      ctx.stroke();
    }

    // The waveform, shifted by the offset and wrapped around the loop.
    // Parts outside the trim are drawn faded.
    const shiftFraction = shownOffset / loopDuration;
    const middle = size.height / 2;
    ctx.fillStyle = waveColor;
    for (let x = 0; x < size.width; x++) {
      const fraction = wrapTime(x / size.width - shiftFraction, 1);
      const time = fraction * loopDuration;
      const peak = peaks[Math.floor(fraction * peaks.length)] ?? 0;
      const half = Math.max(0.5, peak * middle * 0.9);
      ctx.globalAlpha = time >= shownTrim.start && time < shownTrim.end ? 1 : CUT_ALPHA;
      ctx.fillRect(x, middle - half, 1, half * 2);
    }

    // Trim edges: a line with a small tab at the top, pointing into the kept part.
    if (trimmable) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = waveColor;
      for (const [time, direction] of [
        [shownTrim.start, 1],
        [shownTrim.end, -1],
      ] as const) {
        const x = Math.round(wrapTime((time + shownOffset) / loopDuration, 1) * size.width);
        const lineX = direction === 1 ? x : x - 2;
        ctx.fillRect(lineX, 0, 2, size.height);
        ctx.fillRect(direction === 1 ? x : x - 8, 0, 8, 6);
      }
    }
    ctx.globalAlpha = 1;
  }, [
    peaks,
    shownOffset,
    shownTrim.start,
    shownTrim.end,
    size,
    loopDuration,
    beatsPerLoop,
    timing.beatsPerBar,
    movable,
    trimmable,
  ]);

  /**
   * What a press at `x` pixels would grab. Each trim edge can be grabbed from
   * its kept side, so when both edges sit at the same spot (an untrimmed
   * layer), the left side grabs the end and the right side grabs the start.
   */
  function hitTest(x: number, width: number): DragKind {
    if (!trimmable || width === 0) return "move";
    const edgeX = (time: number) => wrapTime((time + offset) / loopDuration, 1) * width;
    // Distance from the edge, measured into the kept part, wrapping round the lane.
    const into = (from: number, to: number) => wrapTime(to - from + 2, width) - 2;
    const fromStart = into(edgeX(trimStart), x);
    const fromEnd = into(x, edgeX(trimEnd));
    if (fromEnd <= EDGE_GRAB_PX && fromEnd <= fromStart) return "trim-end";
    if (fromStart <= EDGE_GRAB_PX) return "trim-start";
    return "move";
  }

  function localX(event: PointerEvent<HTMLCanvasElement> | MouseEvent<HTMLCanvasElement>) {
    return event.clientX - event.currentTarget.getBoundingClientRect().left;
  }

  function commitOffset(next: number) {
    onOffsetChange?.(wrapTime(next, loopDuration));
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (!movable || event.button !== 0) return;
    const width = event.currentTarget.clientWidth;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { kind: hitTest(localX(event), width), startX: event.clientX, width };
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) {
      // Not dragging: show a resize cursor over trim edges.
      const kind = hitTest(localX(event), event.currentTarget.clientWidth);
      event.currentTarget.style.cursor = kind === "move" ? "" : "ew-resize";
      return;
    }
    if (drag.width === 0) return;

    const delta = ((event.clientX - drag.startX) / drag.width) * loopDuration;
    if (drag.kind === "move") {
      let next = offset + delta;
      if (event.shiftKey) next = snapToBeat(next, beatLength);
      setDraftOffset(wrapTime(next, loopDuration));
      return;
    }

    // Trim edges snap to beats on the timeline, which is the layer's own time plus its offset.
    const snap = (time: number) =>
      event.shiftKey ? snapToBeat(time + offset, beatLength) - offset : time;
    setDraftTrim(
      drag.kind === "trim-start"
        ? clampTrim(snap(trimStart + delta), trimEnd, loopDuration)
        : clampTrim(trimStart, snap(trimEnd + delta), loopDuration),
    );
  }

  function onPointerUp() {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (draftOffset !== null) commitOffset(draftOffset);
    if (draftTrim !== null) onTrimChange?.(draftTrim.start, draftTrim.end);
    setDraftOffset(null);
    setDraftTrim(null);
  }

  function onDoubleClick(event: MouseEvent<HTMLCanvasElement>) {
    const kind = hitTest(localX(event), event.currentTarget.clientWidth);
    if (kind === "trim-start") onTrimChange?.(0, trimEnd);
    else if (kind === "trim-end") onTrimChange?.(trimStart, loopDuration);
    else commitOffset(0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!movable) return;
    const step = event.shiftKey ? beatLength : NUDGE_SECONDS;
    if (event.key === "ArrowRight") commitOffset(offset + step);
    else if (event.key === "ArrowLeft") commitOffset(offset - step);
    else if (event.key === "Home") commitOffset(0);
    else return;
    event.preventDefault();
  }

  const label = formatOffset(shownOffset, loopDuration, beatLength);

  return (
    <div className="lane">
      <canvas
        ref={canvasRef}
        className={movable ? "lane-canvas is-movable" : "lane-canvas"}
        {...(movable
          ? {
              tabIndex: 0,
              role: "slider",
              "aria-label": `${name} position`,
              "aria-valuemin": Math.round((-loopDuration / 2) * 1000),
              "aria-valuemax": Math.round((loopDuration / 2) * 1000),
              "aria-valuenow": Math.round(signedOffset(shownOffset, loopDuration) * 1000),
              "aria-valuetext": label,
              onPointerDown,
              onPointerMove,
              onPointerUp,
              onPointerCancel: onPointerUp,
              onPointerLeave: (event: PointerEvent<HTMLCanvasElement>) => {
                if (!dragRef.current) event.currentTarget.style.cursor = "";
              },
              onDoubleClick,
              onKeyDown,
            }
          : { "aria-hidden": true })}
      />
      <div className="lane-playhead" aria-hidden="true" />
    </div>
  );
}
