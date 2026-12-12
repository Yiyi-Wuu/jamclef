// One row per track in the mix: name, where its audio sits, volume, mute,
// delete for layers, and a waveform lane underneath where layers can be moved
// and trimmed. Uploads longer than the loop also get a strip of the whole file
// for choosing which part plays. It's hidden until the row's "from 0:04.0"
// label is clicked, and only one is open at a time.
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { LayerStatus } from "@jamclef/shared";
import type { TrackInfo } from "../audio/LoopPlayer";
import { formatOffset } from "../audio/layerOffset";
import type { LoopTiming } from "../audio/timing";
import { formatAudioStart } from "../audio/uploadLayer";
import { beatSeconds, MAX_LAYER_NAME_LENGTH } from "@jamclef/shared";
import { FileStrip } from "./FileStrip";
import { trackColor } from "./trackColor";
import { WaveformLane } from "./WaveformLane";

/** A saved layer that isn't simply part of the mix: waiting for review, or turned down. */
export interface TrackReview {
  status: Exclude<LayerStatus, "approved">;
  /** Who recorded or uploaded the layer. */
  author: string;
}

/** How much of a meter's level is kept each frame as it falls (about 60 frames a second). */
const METER_FALL = 0.9;

interface TrackListProps {
  tracks: TrackInfo[];
  loopDuration: number;
  timing: LoopTiming;
  /** Where the mix is in the loop, from 0 to 1, or null when stopped. */
  getPlayhead: () => number | null;
  /** How loud a track is right now, from 0 to 1, for its meter. */
  getLevel?: (id: string) => number;
  onVolumeChange: (id: string, volume: number) => void;
  onMutedChange: (id: string, muted: boolean) => void;
  onOffsetChange: (id: string, offset: number) => void;
  onTrimChange: (id: string, start: number, end: number) => void;
  onAudioStartChange: (id: string, seconds: number) => void;
  /** Tracks that can't be moved or deleted, such as the loop itself. */
  fixedTrackIds: string[];
  onDelete: (id: string) => void;
  /** Renames a track. Only tracks `canRename` allows show the rename box. */
  onRename?: (id: string, name: string) => void;
  canRename?: (id: string) => boolean;
  /** Which upload's song strip starts open. None by default. */
  initialOpenStripId?: string | null;
  /** Review status of saved layers, by track id. */
  reviews?: Record<string, TrackReview>;
  /** Given only to the jam's owner, who can approve or decline pending layers. */
  onReview?: (id: string, status: "approved" | "declined") => void;
}

export function TrackList({
  tracks,
  loopDuration,
  timing,
  getPlayhead,
  getLevel,
  onVolumeChange,
  onMutedChange,
  onOffsetChange,
  onTrimChange,
  onAudioStartChange,
  fixedTrackIds,
  onDelete,
  onRename,
  canRename,
  initialOpenStripId = null,
  reviews = {},
  onReview,
}: TrackListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  // At most one song strip is open at a time, so long lists stay compact.
  const [openStripId, setOpenStripId] = useState<string | null>(initialOpenStripId);

  // Moves the playhead line and the meters on every screen refresh. They're
  // CSS variables set directly instead of React state, so the list doesn't
  // re-render 60 times a second.
  useEffect(() => {
    const shown = new Map<string, number>();
    let frame = requestAnimationFrame(function tick() {
      const list = listRef.current;
      if (list) {
        const playhead = getPlayhead();
        list.dataset.playing = String(playhead !== null);
        list.style.setProperty("--playhead", String(playhead ?? 0));
        if (getLevel) {
          for (const row of list.querySelectorAll<HTMLElement>("[data-track-id]")) {
            const id = row.dataset.trackId ?? "";
            const now = playhead === null ? 0 : getLevel(id);
            // Rises at once, falls back gently, like a hardware meter.
            const level = Math.max(now, (shown.get(id) ?? 0) * METER_FALL);
            shown.set(id, level);
            row.style.setProperty("--level", level.toFixed(3));
          }
        }
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [getPlayhead, getLevel]);

  return (
    <ul ref={listRef} className="track-list">
      {tracks.map((track, index) => (
        <TrackRow
          key={track.id}
          track={track}
          color={trackColor(index)}
          fixed={fixedTrackIds.includes(track.id)}
          loopDuration={loopDuration}
          timing={timing}
          onVolumeChange={onVolumeChange}
          onMutedChange={onMutedChange}
          onOffsetChange={onOffsetChange}
          onTrimChange={onTrimChange}
          onAudioStartChange={onAudioStartChange}
          onDelete={onDelete}
          {...(onRename && canRename?.(track.id) ? { onRename } : {})}
          review={reviews[track.id]}
          onReview={onReview}
          stripOpen={openStripId === track.id}
          onStripOpenChange={(open) => setOpenStripId(open ? track.id : null)}
        />
      ))}
    </ul>
  );
}

interface TrackRowProps {
  track: TrackInfo;
  /** This track's color, for its swatch and waveform. */
  color: string;
  fixed: boolean;
  loopDuration: number;
  timing: LoopTiming;
  onVolumeChange: (id: string, volume: number) => void;
  onMutedChange: (id: string, muted: boolean) => void;
  onOffsetChange: (id: string, offset: number) => void;
  onTrimChange: (id: string, start: number, end: number) => void;
  onAudioStartChange: (id: string, seconds: number) => void;
  onDelete: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  review: TrackReview | undefined;
  onReview: ((id: string, status: "approved" | "declined") => void) | undefined;
  stripOpen: boolean;
  onStripOpenChange: (open: boolean) => void;
}

function TrackRow({
  track,
  color,
  fixed,
  loopDuration,
  timing,
  onVolumeChange,
  onMutedChange,
  onOffsetChange,
  onTrimChange,
  onAudioStartChange,
  onDelete,
  onRename,
  review,
  onReview,
  stripOpen,
  onStripOpenChange,
}: TrackRowProps) {
  // Where the file strip is being dragged to, so the lane can preview it.
  const [previewAudioStart, setPreviewAudioStart] = useState<number | null>(null);
  const beatLength = beatSeconds(timing);
  const fullAudio = track.fullAudio;
  const hasStrip = !fixed && fullAudio !== null && fullAudio.length > track.buffer.length;
  const stripId = `${track.id}-strip`;

  return (
    <li
      className={review ? `track is-${review.status}` : "track"}
      data-track-id={track.id}
      style={{ "--track-color": color } as CSSProperties}
    >
      {review && (
        <div className="track-review">
          <span className="track-review-status">
            {review.status === "pending"
              ? `Waiting for the owner · by ${review.author}`
              : `Declined by the owner · by ${review.author}`}
          </span>
          {review.status === "pending" && onReview && (
            <>
              <button
                type="button"
                className="track-button"
                aria-label={`Approve ${track.name}`}
                onClick={() => onReview(track.id, "approved")}
              >
                Approve
              </button>
              <button
                type="button"
                className="track-button"
                aria-label={`Decline ${track.name}`}
                onClick={() => onReview(track.id, "declined")}
              >
                Decline
              </button>
            </>
          )}
        </div>
      )}
      <div className="track-controls">
        <span className="track-name">
          {/* The track's color, which fills up with its sound while playing. */}
          <span className="track-swatch" aria-hidden="true" />
          {onRename ? (
            <TrackName name={track.name} onRename={(name) => onRename(track.id, name)} />
          ) : (
            <span className="track-label">{track.name}</span>
          )}
        </span>
        {hasStrip ? (
          // For a long upload, the label opens the song strip.
          <button
            type="button"
            className="track-offset track-offset-button"
            aria-expanded={stripOpen}
            aria-controls={stripId}
            aria-label={`${track.name}: ${formatAudioStart(track.audioStart)}. Choose which part of the song plays`}
            onClick={() => onStripOpenChange(!stripOpen)}
          >
            {formatAudioStart(track.audioStart)}
            <span aria-hidden="true">{stripOpen ? " ▴" : " ▾"}</span>
          </button>
        ) : (
          <span className="track-offset">
            {fixed
              ? ""
              : fullAudio
                ? formatAudioStart(track.audioStart)
                : formatOffset(track.offset, loopDuration, beatLength)}
          </span>
        )}
        <input
          className="track-volume"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={track.volume}
          aria-label={`${track.name} volume`}
          onChange={(event) => onVolumeChange(track.id, Number(event.target.value))}
        />
        <button
          type="button"
          className="track-button"
          aria-pressed={track.muted}
          onClick={() => onMutedChange(track.id, !track.muted)}
        >
          {track.muted ? "Unmute" : "Mute"}
        </button>
        {fixed ? (
          <span className="track-button-placeholder" />
        ) : (
          <button
            type="button"
            className="track-button"
            aria-label={`Delete ${track.name}`}
            onClick={() => onDelete(track.id)}
          >
            Delete
          </button>
        )}
      </div>
      {hasStrip && stripOpen && (
        <div id={stripId} className="file-strip-panel">
          <FileStrip
            name={track.name}
            fullAudio={fullAudio}
            sampleRate={track.buffer.sampleRate}
            loopFrames={track.buffer.length}
            audioStart={track.audioStart}
            onPreview={setPreviewAudioStart}
            onChange={(seconds) => onAudioStartChange(track.id, seconds)}
          />
          <button
            type="button"
            className="track-button file-strip-done"
            onClick={() => onStripOpenChange(false)}
          >
            Done
          </button>
        </div>
      )}
      <WaveformLane
        name={track.name}
        buffer={track.buffer}
        offset={track.offset}
        trimStart={track.trimStart}
        trimEnd={track.trimEnd}
        fullAudio={fullAudio}
        previewAudioStart={previewAudioStart}
        audioStart={track.audioStart}
        loopDuration={loopDuration}
        timing={timing}
        {...(fixed
          ? {}
          : {
              // Uploads slide along their file; recorded takes rotate.
              ...(fullAudio
                ? { onAudioStartChange: (seconds: number) => onAudioStartChange(track.id, seconds) }
                : { onOffsetChange: (offset: number) => onOffsetChange(track.id, offset) }),
              onTrimChange: (start: number, end: number) => onTrimChange(track.id, start, end),
            })}
      />
    </li>
  );
}

/**
 * A layer's name that turns into a text box when clicked. Enter or clicking
 * away saves; Escape puts the old name back.
 */
function TrackName({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);

  if (!editing) {
    return (
      <button
        type="button"
        className="track-label is-renamable"
        title="Rename"
        aria-label={`${name}. Rename`}
        onClick={() => {
          setDraft(name);
          setEditing(true);
        }}
      >
        {name}
      </button>
    );
  }

  function finish(save: boolean) {
    setEditing(false);
    if (save) onRename(draft);
  }

  return (
    <input
      className="track-name-input"
      aria-label="Layer name"
      value={draft}
      maxLength={MAX_LAYER_NAME_LENGTH}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(true);
        else if (event.key === "Escape") finish(false);
      }}
    />
  );
}
