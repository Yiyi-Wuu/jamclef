import { useCallback, useEffect, useRef, useState } from "react";
import { wrapTime } from "./audio/layerOffset";
import { loadAudio } from "./audio/loadAudio";
import { LOOP_TRACK_ID, LoopPlayer, type TrackInfo } from "./audio/LoopPlayer";
import { recordLayer } from "./audio/recordLayer";
import { RecordingCancelledError, TakeRecorder } from "./audio/TakeRecorder";
import { useLoopPosition } from "./audio/useLoopPosition";
import { Metronome } from "./components/Metronome";
import { RecordPanel } from "./components/RecordPanel";
import { TrackList } from "./components/TrackList";
import { SAMPLE_LOOP } from "./loops";

/**
 * idle: no take. starting: opening the mic (the browser may be asking for
 * permission). active: the take is counting in or recording toward targetTime.
 */
type RecordState =
  { phase: "idle" } | { phase: "starting" } | { phase: "active"; targetTime: number };

/** The result of the last take, shown until the next one starts. */
type Notice = { kind: "success" | "info" | "error"; text: string };

function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function errorMessage(err: unknown): string {
  if (err instanceof DOMException && err.name === "NotAllowedError") {
    return "Microphone access was blocked. Allow it in the browser's address bar and try again.";
  }
  return err instanceof Error ? err.message : String(err);
}

export function App() {
  const loop = SAMPLE_LOOP;
  const { bpm, beatsPerBar, bars } = loop.timing;

  const [player, setPlayer] = useState<LoopPlayer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [recordState, setRecordState] = useState<RecordState>({ phase: "idle" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const progress = useLoopPosition(player, loop.timing, playing);

  const recorderRef = useRef<TakeRecorder | null>(null);
  const takeCountRef = useRef(0);

  // Load the loop once when the page opens.
  useEffect(() => {
    const context = new AudioContext();
    let cancelled = false;

    loadAudio(context, loop.url)
      .then((buffer) => {
        if (cancelled) return;
        const newPlayer = new LoopPlayer(context, buffer, loop.title);
        setPlayer(newPlayer);
        setTracks(newPlayer.getTracks());
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });

    // Leaving the page releases the mic and closes the audio context.
    return () => {
      cancelled = true;
      recorderRef.current?.close();
      recorderRef.current = null;
      void context.close();
    };
  }, [loop.url, loop.title]);

  async function togglePlay() {
    if (!player) return;
    if (player.isPlaying) {
      recorderRef.current?.cancel();
      player.stop();
      setPlaying(false);
    } else {
      await player.play();
      setPlaying(true);
    }
  }

  async function record() {
    if (!player || !player.isPlaying || recordState.phase !== "idle") return;
    setNotice(null);
    setRecordState({ phase: "starting" });

    try {
      recorderRef.current ??= await TakeRecorder.create(player.audioContext);

      const buffer = await recordLayer(player, recorderRef.current, loop.timing, (targetTime) =>
        setRecordState({ phase: "active", targetTime }),
      );

      takeCountRef.current += 1;
      const number = takeCountRef.current;
      player.addLayer(`take-${number}`, `Take ${number}`, buffer);
      setTracks(player.getTracks());
      setNotice({ kind: "success", text: `Take ${number} added to the mix.` });
    } catch (err) {
      setNotice(
        err instanceof RecordingCancelledError
          ? { kind: "info", text: "Recording discarded." }
          : { kind: "error", text: errorMessage(err) },
      );
    } finally {
      setRecordState({ phase: "idle" });
    }
  }

  const getAudioTime = useCallback(() => player?.currentTime ?? 0, [player]);

  const getPlayhead = useCallback(() => {
    const startTime = player?.startTime ?? null;
    if (!player || startTime === null || player.currentTime < startTime) return null;
    return wrapTime(player.currentTime - startTime, player.loopDuration) / player.loopDuration;
  }, [player]);

  function changeVolume(id: string, volume: number) {
    player?.setVolume(id, volume);
    if (player) setTracks(player.getTracks());
  }

  function changeMuted(id: string, muted: boolean) {
    player?.setMuted(id, muted);
    if (player) setTracks(player.getTracks());
  }

  function changeOffset(id: string, offset: number) {
    player?.setOffset(id, offset);
    if (player) setTracks(player.getTracks());
  }

  function changeTrim(id: string, start: number, end: number) {
    player?.setTrim(id, start, end);
    if (player) setTracks(player.getTracks());
  }

  function deleteLayer(id: string) {
    player?.removeLayer(id);
    if (player) setTracks(player.getTracks());
  }

  const hint = playing
    ? "Wear headphones so the mic doesn't pick up the speakers."
    : "Press Play, then Record to add a layer.";

  return (
    <main className="page">
      <header className="page-header">
        <h1>JamClef</h1>
      </header>

      <section className="player" aria-label="Loop player">
        <div>
          <h2 className="loop-title">{loop.title}</h2>
          <p className="loop-meta">{`${bpm} BPM · ${beatsPerBar}/4 · ${bars} bars`}</p>
        </div>

        <Metronome beatsPerBar={beatsPerBar} activeBeat={progress?.position.beat ?? null} />

        <p className="loop-position">
          {progress
            ? `Bar ${progress.position.bar} of ${bars} · Beat ${progress.position.beat}`
            : `Bar – of ${bars} · Beat –`}
        </p>

        <div className="player-controls">
          <button
            type="button"
            className="play-button"
            onClick={() => void togglePlay()}
            disabled={!player}
          >
            {playing ? "Stop" : "Play"}
          </button>
          <span className="player-status" role="status">
            {loadError
              ? `Couldn't load the loop: ${loadError}`
              : !player
                ? "Loading loop…"
                : progress
                  ? `Playing for ${formatElapsed(progress.elapsedSeconds)}`
                  : "Ready"}
          </span>
        </div>
      </section>

      <section className="player" aria-label="Layers">
        <div className="section-heading">
          <h2 className="section-title">Mix</h2>
          <button
            type="button"
            className="record-button"
            onClick={() => void record()}
            disabled={!playing || recordState.phase !== "idle"}
          >
            <span className="rec-dot" aria-hidden="true" />
            Record layer
          </button>
        </div>

        {recordState.phase === "starting" && (
          <p className="player-status" role="status">
            Opening the microphone…
          </p>
        )}

        {recordState.phase === "active" && player && (
          <RecordPanel
            getTime={getAudioTime}
            targetTime={recordState.targetTime}
            loopDuration={player.loopDuration}
            timing={loop.timing}
            onStopAndKeep={() => recorderRef.current?.stop()}
            onDiscard={() => recorderRef.current?.cancel()}
          />
        )}

        {recordState.phase === "idle" && (
          <p
            className={notice ? `player-status notice is-${notice.kind}` : "player-status"}
            role="status"
          >
            {notice?.text ?? hint}
          </p>
        )}

        {tracks.length > 0 && player && (
          <>
            <TrackList
              tracks={tracks}
              loopDuration={player.loopDuration}
              timing={loop.timing}
              getPlayhead={getPlayhead}
              fixedTrackIds={[LOOP_TRACK_ID]}
              onVolumeChange={changeVolume}
              onMutedChange={changeMuted}
              onOffsetChange={changeOffset}
              onTrimChange={changeTrim}
              onDelete={deleteLayer}
            />
            {tracks.length > 1 && (
              <p className="player-status">
                Drag a layer to move it, or drag its edges to trim it. Hold Shift to snap to beats.
                Double-click to undo.
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
