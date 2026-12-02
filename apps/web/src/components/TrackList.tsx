// One row per track in the mix: name, how far it's been moved, volume, mute,
// delete for layers, and a waveform lane underneath where layers can be moved
// and trimmed.
import { useEffect, useRef } from "react";
import type { TrackInfo } from "../audio/LoopPlayer";
import { formatOffset } from "../audio/layerOffset";
import type { LoopTiming } from "../audio/timing";
import { WaveformLane } from "./WaveformLane";

interface TrackListProps {
  tracks: TrackInfo[];
  loopDuration: number;
  timing: LoopTiming;
  /** Where the mix is in the loop, from 0 to 1, or null when stopped. */
  getPlayhead: () => number | null;
  onVolumeChange: (id: string, volume: number) => void;
  onMutedChange: (id: string, muted: boolean) => void;
  onOffsetChange: (id: string, offset: number) => void;
  onTrimChange: (id: string, start: number, end: number) => void;
  /** Tracks that can't be moved or deleted, such as the loop itself. */
  fixedTrackIds: string[];
  onDelete: (id: string) => void;
}

export function TrackList({
  tracks,
  loopDuration,
  timing,
  getPlayhead,
  onVolumeChange,
  onMutedChange,
  onOffsetChange,
  onTrimChange,
  fixedTrackIds,
  onDelete,
}: TrackListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // Moves the playhead line on every screen refresh. It sets a CSS variable
  // directly instead of using React state, so the list doesn't re-render 60
  // times a second.
  useEffect(() => {
    let frame = requestAnimationFrame(function tick() {
      const list = listRef.current;
      if (list) {
        const playhead = getPlayhead();
        list.dataset.playing = String(playhead !== null);
        list.style.setProperty("--playhead", String(playhead ?? 0));
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [getPlayhead]);

  const beatLength = 60 / timing.bpm;

  return (
    <ul ref={listRef} className="track-list">
      {tracks.map((track) => {
        const fixed = fixedTrackIds.includes(track.id);
        return (
          <li key={track.id} className="track">
            <div className="track-controls">
              <span className="track-name">{track.name}</span>
              <span className="track-offset">
                {fixed ? "" : formatOffset(track.offset, loopDuration, beatLength)}
              </span>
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
            <WaveformLane
              name={track.name}
              buffer={track.buffer}
              offset={track.offset}
              trimStart={track.trimStart}
              trimEnd={track.trimEnd}
              loopDuration={loopDuration}
              timing={timing}
              {...(fixed
                ? {}
                : {
                    onOffsetChange: (offset: number) => onOffsetChange(track.id, offset),
                    onTrimChange: (start: number, end: number) =>
                      onTrimChange(track.id, start, end),
                  })}
            />
          </li>
        );
      })}
    </ul>
  );
}
