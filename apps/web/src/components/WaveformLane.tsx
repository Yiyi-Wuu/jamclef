// One track's waveform across one loop, with bar and beat lines.
//
// A movable layer has two handles that mark the part of the loop where it
// plays (the trim window), with the kept part shaded.
// - Drag anywhere else to move the layer's audio earlier or later. The handles
//   stay where they are.
//   - A recorded take loops, so its audio rotates: what goes past the end
//     comes round to the start.
//   - An upload slides along its file instead, with no wrapping: dragging
//     left brings in later parts of the song, dragging right starts the song
//     later with silence before it.
// - Drag a handle to trim. The handles start at the very ends of the lane, so
//   the whole loop plays until they're moved in. Outside them, the audio is
//   drawn faded and plays as silence.
// - Hold Shift while dragging to snap to beats.
// - Arrow keys nudge the position by 5 ms; Shift + arrow moves by one beat.
// - Double-click a handle to undo that trim, or anywhere else (or press Home)
//   to put the audio back where it was recorded (for an upload: the song's
//   start at bar 1).
// - For an upload, the part of the file that plays can also be chosen in
//   FileStrip; while that's dragged, this lane previews it.
// While dragging only the drawing changes. The sound changes when the drag
// ends, so the audio doesn't restart on every mouse movement.
import { useEffect, useMemo, useRef, useState } from "react";
import { beatSeconds } from "@jamclef/shared";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { cutLoop } from "../audio/layerBuffer";
import { formatOffset, signedOffset, snapToBeat, wrapTime } from "../audio/layerOffset";
import type { LoopTiming } from "../audio/timing";
import { clampTrim, type Trim } from "../audio/trim";
import {
  audioStartAfterDrag,
  audioStartRange,
  clampAudioStart,
  formatAudioStart,
} from "../audio/uploadLayer";
import { prepareCanvas, useElementSize } from "./useElementSize";
import { computePeaks } from "./waveform";

const PEAK_COLUMNS = 1024;
const NUDGE_SECONDS = 0.005;
/** Handle width in pixels. Each handle sits just inside the kept part. */
const HANDLE_PX = 6;
/** How far either side of a handle, in pixels, still grabs it. */
const HANDLE_GRAB_PX = 8;
const CUT_ALPHA = 0.25;

type DragKind = "move" | "trim-start" | "trim-end";

interface WaveformLaneProps {
  name: string;
  buffer: AudioBuffer;
  /** How far the layer's audio has been moved later, in seconds, from 0 up to the loop length. */
  offset: number;
  trimStart: number;
  trimEnd: number;
  loopDuration: number;
  timing: LoopTiming;
  /** Called with the new offset when a move finishes. Leave out to make the lane fixed. */
  onOffsetChange?: (offset: number) => void;
  /** Called with the new trim when a trim drag finishes. */
  onTrimChange?: (start: number, end: number) => void;
  /** For uploads: the whole file, and a start in it (seconds) to preview. */
  fullAudio?: Float32Array | null;
  previewAudioStart?: number | null;
  /** For uploads: where bar 1 is in the file, in seconds (negative: before the song). */
  audioStart?: number;
  /**
   * For uploads: called with the new start when a move finishes. When given
   * (with `fullAudio`), moving slides the song instead of rotating it.
   */
  onAudioStartChange?: (seconds: number) => void;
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
  fullAudio = null,
  previewAudioStart = null,
  audioStart = 0,
  onAudioStartChange,
}: WaveformLaneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(canvasRef);
  const dragRef = useRef<{ kind: DragKind; startX: number; width: number } | null>(null);
  const [draftOffset, setDraftOffset] = useState<number | null>(null);
  const [draftTrim, setDraftTrim] = useState<Trim | null>(null);
  const [draftAudioStart, setDraftAudioStart] = useState<number | null>(null);

  const slides = fullAudio !== null && onAudioStartChange !== undefined;
  const range = useMemo(
    () => audioStartRange((fullAudio?.length ?? 0) / buffer.sampleRate, loopDuration),
    [fullAudio, buffer.sampleRate, loopDuration],
  );

  const bufferPeaks = useMemo(() => computePeaks(readChannels(buffer), PEAK_COLUMNS), [buffer]);
  // While an upload is dragged (here or in the file strip), draw the part of
  // the file that will play. Loop position p shows the file at p + start,
  // silent where that's outside the file.
  const previewStart = draftAudioStart ?? previewAudioStart;
  const previewPeaks = useMemo(() => {
    if (previewStart === null || !fullAudio) return null;
    const from = Math.round(previewStart * buffer.sampleRate);
    return computePeaks([cutLoop(fullAudio, from, buffer.length)], PEAK_COLUMNS);
  }, [previewStart, fullAudio, buffer]);
  const peaks = previewPeaks ?? bufferPeaks;
  const beatLength = beatSeconds(timing);
  const beatsPerLoop = timing.beatsPerBar * timing.bars;
  // Uploads never rotate: their offset stays 0 and they slide instead.
  const shownOffset = slides ? 0 : (draftOffset ?? offset);
  const shownTrim = draftTrim ?? { start: trimStart, end: trimEnd };
  const shownAudioStart = previewStart ?? audioStart;
  const movable = onOffsetChange !== undefined || slides;
  const trimmable = onTrimChange !== undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const ctx = prepareCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    const styles = getComputedStyle(canvas);
    const gridColor = styles.getPropertyValue("--border");
    const barColor = styles.getPropertyValue("--text-muted");
    const waveColor =
      styles.getPropertyValue("--track-color") || styles.getPropertyValue("--accent");
    const toX = (time: number) => (time / loopDuration) * size.width;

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

    // The trim window, as a shaded block behind the waveform. It stays put on
    // the timeline while the audio moves.
    const keptLeft = toX(shownTrim.start);
    const keptRight = toX(shownTrim.end);
    if (movable) {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = waveColor;
      ctx.fillRect(keptLeft, 0, keptRight - keptLeft, size.height);
    }

    // The waveform, rotated by the offset. Outside the trim window it's faded.
    const middle = size.height / 2;
    ctx.fillStyle = waveColor;
    for (let x = 0; x < size.width; x++) {
      const position = (x / size.width) * loopDuration;
      const audioTime = wrapTime(position - shownOffset, loopDuration);
      const peak = peaks[Math.floor((audioTime / loopDuration) * peaks.length)] ?? 0;
      const half = Math.max(0.5, peak * middle * 0.9);
      const kept = position >= shownTrim.start && position < shownTrim.end;
      ctx.globalAlpha = kept ? 1 : CUT_ALPHA;
      ctx.fillRect(x, middle - half, 1, half * 2);
    }

    // A handle at each end of the trim window, just inside it.
    if (trimmable) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = waveColor;
      ctx.fillRect(keptLeft, 0, HANDLE_PX, size.height);
      ctx.fillRect(keptRight - HANDLE_PX, 0, HANDLE_PX, size.height);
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

  /** What a press at `x` pixels would grab: a handle if one is close, otherwise the clip. */
  function hitTest(x: number, width: number): DragKind {
    if (!trimmable || width === 0) return "move";
    const toX = (time: number) => (time / loopDuration) * width;
    // The middle of each handle, which sits just inside the kept part.
    const startHandle = toX(trimStart) + HANDLE_PX / 2;
    const endHandle = toX(trimEnd) - HANDLE_PX / 2;
    const toStart = Math.abs(x - startHandle);
    const toEnd = Math.abs(x - endHandle);
    if (Math.min(toStart, toEnd) > HANDLE_GRAB_PX) return "move";
    return toStart <= toEnd ? "trim-start" : "trim-end";
  }

  function localX(event: PointerEvent<HTMLCanvasElement> | MouseEvent<HTMLCanvasElement>) {
    return event.clientX - event.currentTarget.getBoundingClientRect().left;
  }

  function commitOffset(next: number) {
    onOffsetChange?.(wrapTime(next, loopDuration));
  }

  /** Sends a new upload start, unless it's where the upload already is. */
  function commitAudioStart(next: number) {
    const start = clampAudioStart(next, range);
    if (start !== audioStart) onAudioStartChange?.(start);
  }

  /**
   * Moves the audio later by `delta` seconds (earlier if negative): an
   * upload slides along its file, a take rotates.
   */
  function nudge(delta: number) {
    if (slides) commitAudioStart(audioStart - delta);
    else commitOffset(offset + delta);
  }

  function resetPosition() {
    if (slides) commitAudioStart(0);
    else resetPosition();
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
      // Not dragging: show a resize cursor over handles.
      const kind = hitTest(localX(event), event.currentTarget.clientWidth);
      event.currentTarget.style.cursor = kind === "move" ? "" : "ew-resize";
      return;
    }
    if (drag.width === 0) return;

    const delta = ((event.clientX - drag.startX) / drag.width) * loopDuration;
    if (drag.kind === "move" && slides) {
      setDraftAudioStart(audioStartAfterDrag(audioStart, delta, beatLength, event.shiftKey, range));
      return;
    }
    if (drag.kind === "move") {
      let next = offset + delta;
      if (event.shiftKey) next = snapToBeat(next, beatLength);
      setDraftOffset(wrapTime(next, loopDuration));
      return;
    }

    // Handles are on the loop's timeline, so they snap straight to its beats.
    const snap = (time: number) => (event.shiftKey ? snapToBeat(time, beatLength) : time);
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
    if (draftAudioStart !== null) commitAudioStart(draftAudioStart);
    if (draftTrim !== null) onTrimChange?.(draftTrim.start, draftTrim.end);
    setDraftOffset(null);
    setDraftAudioStart(null);
    setDraftTrim(null);
  }

  function onDoubleClick(event: MouseEvent<HTMLCanvasElement>) {
    const kind = hitTest(localX(event), event.currentTarget.clientWidth);
    if (kind === "trim-start") onTrimChange?.(0, trimEnd);
    else if (kind === "trim-end") onTrimChange?.(trimStart, loopDuration);
    else resetPosition();
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!movable) return;
    const step = event.shiftKey ? beatLength : NUDGE_SECONDS;
    if (event.key === "ArrowRight") nudge(step);
    else if (event.key === "ArrowLeft") nudge(-step);
    else if (event.key === "Home") resetPosition();
    else return;
    event.preventDefault();
  }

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
              // For an upload, the value is how much later the song plays, so
              // right (later) is up, as it is for a take.
              ...(slides
                ? {
                    "aria-valuemin": Math.round(-range.latest * 1000),
                    "aria-valuemax": Math.round(-range.earliest * 1000),
                    "aria-valuenow": Math.round(-shownAudioStart * 1000),
                    "aria-valuetext": formatAudioStart(shownAudioStart),
                  }
                : {
                    "aria-valuemin": Math.round((-loopDuration / 2) * 1000),
                    "aria-valuemax": Math.round((loopDuration / 2) * 1000),
                    "aria-valuenow": Math.round(signedOffset(shownOffset, loopDuration) * 1000),
                    "aria-valuetext": formatOffset(shownOffset, loopDuration, beatLength),
                  }),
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
