import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { makeClickSamples } from "./audio/click";
import { wrapTime } from "./audio/layerOffset";
import { loadAudio } from "./audio/loadAudio";
import { LOOP_TRACK_ID, LoopPlayer, type TrackInfo } from "./audio/LoopPlayer";
import { recordLayer } from "./audio/recordLayer";
import { RecordingCancelledError, TakeRecorder } from "./audio/TakeRecorder";
import { barSeconds } from "./audio/timing";
import { decodeLayerFile, layerNameFromFile } from "./audio/uploadLayer";
import { useLoopPosition } from "./audio/useLoopPosition";
import { AccountMenu } from "./components/AccountMenu";
import { Metronome } from "./components/Metronome";
import { RecordPanel } from "./components/RecordPanel";
import { TrackList } from "./components/TrackList";
import { jamPath } from "./jamPath";
import type { LoopInfo } from "./loops";
import { restoreLayers, saveJam } from "./savedJam";

/**
 * idle: no take. starting: opening the mic (the browser may be asking for
 * permission). active: the take is counting in or recording toward targetTime.
 */
type RecordState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "active"; targetTime: number; startBar: number };

/** Count-in lengths offered next to the Record button, in bars. */
const COUNT_IN_OPTIONS = [1, 2, 4];

/** Saving the mix as a jam: in progress, or done with its share link. */
type SaveState =
  | { phase: "idle" }
  | { phase: "saving"; done: number; total: number }
  | { phase: "saved"; url: string };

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

export function App({ loop }: { loop: LoopInfo }) {
  const { bpm, beatsPerBar, bars } = loop.timing;

  const [player, setPlayer] = useState<LoopPlayer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [recordState, setRecordState] = useState<RecordState>({ phase: "idle" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [countInBars, setCountInBars] = useState(1);
  const [metronome, setMetronome] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [save, setSave] = useState<SaveState>({ phase: "idle" });
  const [copied, setCopied] = useState(false);
  const progress = useLoopPosition(player, loop.timing, playing);

  const recorderRef = useRef<TakeRecorder | null>(null);
  const takeCountRef = useRef(0);
  const uploadCountRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load the loop, and any saved layers, once when the page opens.
  useEffect(() => {
    const context = new AudioContext();
    let cancelled = false;

    loadAudio(context, loop.url)
      .then(async (buffer) => {
        if (cancelled) return;
        const newPlayer = new LoopPlayer(context, buffer, loop.title);

        const click = context.createBuffer(1, newPlayer.loopFrames, context.sampleRate);
        const clickSamples = makeClickSamples(
          context.sampleRate,
          newPlayer.loopFrames,
          loop.timing,
        );
        click.copyToChannel(clickSamples, 0);
        newPlayer.setClickBuffer(click);

        await restoreLayers(newPlayer, loop.layers ?? []);
        if (cancelled) return;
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
  }, [loop]);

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
    if (!player || recordState.phase !== "idle") return;
    setNotice(null);
    setRecordState({ phase: "starting" });
    let startedPlayback = false;

    try {
      // Open the mic first, so a permission prompt can't eat into the count-in.
      recorderRef.current ??= await TakeRecorder.create(player.audioContext);

      // Recording from stopped starts playback, with the count-in as pre-roll.
      if (!player.isPlaying) {
        await player.play(countInBars * barSeconds(loop.timing));
        setPlaying(true);
        startedPlayback = true;
      }

      const buffer = await recordLayer(
        player,
        recorderRef.current,
        loop.timing,
        countInBars,
        (targetTime, startBar) => {
          player.clickUntil(targetTime);
          setRecordState({ phase: "active", targetTime, startBar });
        },
      );

      takeCountRef.current += 1;
      const number = takeCountRef.current;
      player.addLayer(`take-${number}`, `Take ${number}`, buffer);
      setTracks(player.getTracks());
      setNotice({ kind: "success", text: `Take ${number} added to the mix.` });
    } catch (err) {
      // Silence any count-in clicks still to come.
      player.setMetronome(player.metronome);
      // If Record started playback, cancelling stops it again, like a DAW.
      if (startedPlayback && player.isPlaying) {
        player.stop();
        setPlaying(false);
      }
      setNotice(
        err instanceof RecordingCancelledError
          ? { kind: "info", text: "Recording discarded." }
          : { kind: "error", text: errorMessage(err) },
      );
    } finally {
      setRecordState({ phase: "idle" });
    }
  }

  function toggleMetronome() {
    if (!player) return;
    player.setMetronome(!metronome);
    setMetronome(!metronome);
  }

  async function uploadLayer(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Clear the picker so choosing the same file again still triggers a change.
    input.value = "";
    if (!player || !file) return;

    setNotice(null);
    setUploading(true);
    try {
      const { buffer, fullAudio } = await decodeLayerFile(
        player.audioContext,
        file,
        player.loopFrames,
      );
      uploadCountRef.current += 1;
      const name = layerNameFromFile(file.name);
      player.addLayer(`upload-${uploadCountRef.current}`, name, buffer, fullAudio);
      setTracks(player.getTracks());
      setNotice({
        kind: "success",
        text: `"${name}" added. Drag the box in its song strip to pick which part plays.`,
      });
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err) });
    } finally {
      setUploading(false);
    }
  }

  async function saveAndShare() {
    if (!player) return;
    setNotice(null);
    setCopied(false);
    setSave({ phase: "saving", done: 0, total: tracks.length });
    try {
      const id = await saveJam(loop, player.getTracks(), (progress) =>
        setSave({ phase: "saving", ...progress }),
      );
      // Show the share link in the address bar too, without reloading.
      window.history.replaceState(null, "", jamPath(id));
      setSave({ phase: "saved", url: new URL(jamPath(id), window.location.origin).href });
    } catch (err) {
      setSave({ phase: "idle" });
      setNotice({ kind: "error", text: `Couldn't save: ${errorMessage(err)}` });
    }
  }

  async function copyShareLink(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }

  const getAudioTime = useCallback(() => player?.currentTime ?? 0, [player]);

  const getPlayhead = useCallback(() => {
    const startTime = player?.startTime ?? null;
    const soundStart = player?.soundStartTime ?? null;
    if (!player || startTime === null || soundStart === null) return null;
    if (player.currentTime < soundStart) return null;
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

  function changeAudioStart(id: string, seconds: number) {
    player?.setAudioStart(id, seconds);
    if (player) setTracks(player.getTracks());
  }

  function deleteLayer(id: string) {
    player?.removeLayer(id);
    if (player) setTracks(player.getTracks());
  }

  const hint = playing
    ? "Wear headphones so the mic doesn't pick up the speakers."
    : "Press Record to record a layer after the count-in, or Play to listen.";

  return (
    <main className="page">
      <header className="page-header">
        <h1>JamClef</h1>
        <AccountMenu unsavedWork={tracks.length > 1 && save.phase !== "saved"} />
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
          <button
            type="button"
            className="toggle-button"
            aria-pressed={metronome}
            onClick={toggleMetronome}
            disabled={!player}
          >
            Click
          </button>
          <button
            type="button"
            className="toggle-button"
            onClick={() => void saveAndShare()}
            disabled={!player || save.phase === "saving" || recordState.phase !== "idle"}
          >
            {save.phase !== "saving"
              ? "Save & share"
              : save.done < save.total
                ? `Uploading ${save.done} of ${save.total}…`
                : "Saving…"}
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

        {save.phase === "saved" && (
          <div className="share-box">
            <label className="share-label">
              Share link
              <input
                className="share-link"
                readOnly
                value={save.url}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <button
              type="button"
              className="track-button"
              onClick={() => void copyShareLink(save.url)}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
      </section>

      <section className="player" aria-label="Layers">
        <div className="section-heading">
          <h2 className="section-title">Mix</h2>
          <div className="record-controls">
            <label className="count-in-select">
              Count-in
              <select
                value={countInBars}
                onChange={(event) => setCountInBars(Number(event.target.value))}
                disabled={recordState.phase !== "idle"}
              >
                {COUNT_IN_OPTIONS.map((bars) => (
                  <option key={bars} value={bars}>
                    {bars === 1 ? "1 bar" : `${bars} bars`}
                  </option>
                ))}
              </select>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(event) => void uploadLayer(event)}
            />
            <button
              type="button"
              className="record-button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!player || uploading || recordState.phase !== "idle"}
            >
              {uploading ? "Adding…" : "Upload"}
            </button>
            <button
              type="button"
              className="record-button"
              onClick={() => void record()}
              disabled={!player || recordState.phase !== "idle"}
            >
              <span className="rec-dot" aria-hidden="true" />
              Record layer
            </button>
          </div>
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
            startBar={recordState.startBar}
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
              onAudioStartChange={changeAudioStart}
              onDelete={deleteLayer}
            />
            {tracks.length > 1 && (
              <p className="player-status">
                Drag a layer to move its audio, or drag the two handles to choose where it plays. A
                recording wraps round the loop as it moves. An upload slides along the song instead:
                drag it left to bring in later parts, or use the box in the song strip. Hold Shift
                to snap to beats. Double-click to undo.
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
