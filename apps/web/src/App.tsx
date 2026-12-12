import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { MAX_LAYER_NAME_LENGTH, timeSignature } from "@jamclef/shared";
import type { Layer } from "@jamclef/shared";
import { authClient } from "./api/authClient";
import { renameLayer, reviewLayer } from "./api/jamApi";
import { makeClickSamples } from "./audio/click";
import { wrapTime } from "./audio/layerOffset";
import { loadSavedAudio } from "./audio/loadAudio";
import { loudnessGain } from "./audio/loudness";
import { LOOP_TRACK_ID, LoopPlayer, type MixSnapshot, type TrackInfo } from "./audio/LoopPlayer";
import { recordLayer } from "./audio/recordLayer";
import { RecordingCancelledError, TakeRecorder } from "./audio/TakeRecorder";
import { barSeconds } from "./audio/timing";
import { decodeLayerFile, layerNameFromFile } from "./audio/uploadLayer";
import { useLoopPosition } from "./audio/useLoopPosition";
import { TopBar } from "./components/TopBar";
import { FollowButton } from "./components/FollowButton";
import { JamCover } from "./components/JamCover";
import { MoreMenu } from "./components/MoreMenu";
import { Metronome } from "./components/Metronome";
import { RecordPanel } from "./components/RecordPanel";
import { ReportJam } from "./components/ReportJam";
import { SharePanel } from "./components/SharePanel";
import { Toast } from "./components/Toast";
import type { ToastMessage } from "./components/Toast";
import { UndoIcon } from "./components/UndoIcon";
import { TrackList } from "./components/TrackList";
import type { TrackReview } from "./components/TrackList";
import { jamPath } from "./jamPath";
import type { LoopInfo } from "./loops";
import { MixHistory } from "./mixHistory";
import { addLayers, restoreLayers, savedTrackId, saveJam } from "./savedJam";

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

/** Saving the mix, or new layers, to the API. */
type SaveState = { phase: "idle" } | { phase: "saving"; done: number; total: number };

/** A saved layer's review status, plus its id for approving or declining it. */
type Review = TrackReview & { layerId: string };

/** The review entry for a saved layer that isn't approved, by its track id. */
/** Which server layer a saved track is, and who made it. */
interface SavedLayerInfo {
  layerId: string;
  authorId: string;
}

function reviewEntries(layers: Layer[], trackIds: string[]): Record<string, Review> {
  const entries: Record<string, Review> = {};
  layers.forEach((layer, i) => {
    const trackId = trackIds[i];
    if (layer.status !== "approved" && trackId) {
      entries[trackId] = { status: layer.status, author: layer.author.name, layerId: layer.id };
    }
  });
  return entries;
}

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
  const signature = timeSignature(loop.timing);

  const [player, setPlayer] = useState<LoopPlayer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [recordState, setRecordState] = useState<RecordState>({ phase: "idle" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Stable, so the message's timer isn't restarted by every re-render.
  const hideToast = useCallback(() => setToast(null), []);
  // Undo and redo for mix changes. The history lives in a ref, since it
  // changes without needing a re-render; these two flags drive the buttons.
  const historyRef = useRef(new MixHistory<MixSnapshot>());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // Saved layers by track id: which server layer each one is, and who made it.
  const [savedLayers, setSavedLayers] = useState<Record<string, SavedLayerInfo>>(() =>
    Object.fromEntries(
      (loop.layers ?? []).map((layer) => [
        savedTrackId(layer.id),
        { layerId: layer.id, authorId: layer.author.id },
      ]),
    ),
  );
  const [countInBars, setCountInBars] = useState(1);
  const [metronome, setMetronome] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [save, setSave] = useState<SaveState>({ phase: "idle" });
  const { data: session } = authClient.useSession();
  // Set once the mix has been saved, either earlier (a share link) or on this page.
  const [jamId, setJamId] = useState<string | null>(loop.jamId ?? null);
  // Tracks already stored on the server. Only the others are sent when saving.
  const [savedIds, setSavedIds] = useState<Set<string>>(
    () => new Set([LOOP_TRACK_ID, ...(loop.layers ?? []).map((layer) => savedTrackId(layer.id))]),
  );
  const [reviews, setReviews] = useState<Record<string, Review>>(() => {
    const layers = loop.layers ?? [];
    return reviewEntries(
      layers,
      layers.map((layer) => savedTrackId(layer.id)),
    );
  });
  const progress = useLoopPosition(player, loop.timing, playing);

  const recorderRef = useRef<TakeRecorder | null>(null);
  const takeCountRef = useRef(0);
  const uploadCountRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load the loop, and any saved layers, once when the page opens.
  useEffect(() => {
    const context = new AudioContext();
    let cancelled = false;

    loadSavedAudio(context, { audioUrl: loop.url, flacUrl: loop.flacUrl ?? null })
      .then(async (buffer) => {
        if (cancelled) return;
        const newPlayer = new LoopPlayer(context, buffer, loop.title);
        newPlayer.setLoudnessGain(LOOP_TRACK_ID, loudnessGain(loop.loudnessLufs));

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
      remember(`recording Take ${number}`);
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
          ? { kind: "info", text: "Recording discarded" }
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
      remember(`adding ${name}`);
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

  // A jam started on this page belongs to whoever is signed in.
  const ownerId = loop.ownerId ?? session?.user.id;
  const isOwner = session !== null && session !== undefined && session.user.id === ownerId;
  const unsaved = tracks.filter((track) => !savedIds.has(track.id));
  const shareUrl = jamId ? new URL(jamPath(jamId), window.location.origin).href : null;

  /** Saves a new jam, or adds the new layers to the jam that's already saved. */
  async function saveToServer() {
    if (!player) return;
    setNotice(null);
    const onProgress = (progress: { done: number; total: number }) =>
      setSave({ phase: "saving", ...progress });
    try {
      if (!jamId) {
        const all = player.getTracks();
        onProgress({ done: 0, total: all.length });
        const id = await saveJam(loop, all, onProgress);
        // Show the share link in the address bar too, without reloading.
        window.history.replaceState(null, "", jamPath(id));
        setJamId(id);
        // "Save & share": the link is what they want next.
        setSharing(true);
        setSavedIds(new Set(all.map((track) => track.id)));
        return;
      }
      const newTracks = unsaved;
      const layers = await addLayers(jamId, loop.timing, newTracks, onProgress);
      setSavedIds((ids) => new Set([...ids, ...newTracks.map((track) => track.id)]));
      setSavedLayers((current) => ({
        ...current,
        ...Object.fromEntries(
          layers.flatMap((layer, i) => {
            const trackId = newTracks[i]?.id;
            return trackId ? [[trackId, { layerId: layer.id, authorId: layer.author.id }]] : [];
          }),
        ),
      }));
      setReviews((current) => ({
        ...current,
        ...reviewEntries(
          layers,
          newTracks.map((track) => track.id),
        ),
      }));
      const count = layers.length === 1 ? "1 layer" : `${layers.length} layers`;
      setNotice({
        kind: "success",
        text: isOwner
          ? `Added ${count} to the jam.`
          : `Sent ${count} to the owner. They join the mix once the owner approves them.`,
      });
    } catch (err) {
      setNotice({ kind: "error", text: `Couldn't save: ${errorMessage(err)}` });
    } finally {
      setSave({ phase: "idle" });
    }
  }

  /** The owner approves or declines a layer. A declined layer leaves the mix. */
  async function reviewTrack(trackId: string, status: "approved" | "declined") {
    const entry = reviews[trackId];
    if (!player || !jamId || !entry) return;
    setNotice(null);
    try {
      await reviewLayer(jamId, entry.layerId, status);
      if (status === "declined") {
        player.removeLayer(trackId);
        setTracks(player.getTracks());
        // Earlier mix states still hold this layer; undoing to one would
        // bring a declined layer back into the mix.
        historyRef.current = new MixHistory<MixSnapshot>();
        syncHistoryFlags();
      }
      setReviews(({ [trackId]: _done, ...rest }) => rest);
      setNotice({
        kind: "success",
        text: status === "approved" ? "Layer approved. Everyone hears it now." : "Layer declined.",
      });
    } catch (err) {
      setNotice({ kind: "error", text: `Couldn't save that: ${errorMessage(err)}` });
    }
  }

  // Someone the owner added as a listener: they can play the jam, not add to it.
  const listenOnly = Boolean(session) && !isOwner && loop.canAddLayers === false;

  const saveLabel = !jamId
    ? "Save & share"
    : !session
      ? "Sign in to add layers"
      : isOwner
        ? "Add to jam"
        : "Send to owner";

  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [coverUrl, setCoverUrl] = useState(loop.coverUrl ?? null);

  const moreActions = [
    ...(loop.jamId && session && !isOwner
      ? [{ label: "Report jam", onSelect: () => setReporting(true) }]
      : []),
  ];
  // Save sits in the header only when there's something to save.
  const showSave = !listenOnly && (!jamId || unsaved.length > 0);
  async function copyShareLink(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }

  // Closing or leaving the page asks first while there are unsaved layers.
  const hasUnsaved = unsaved.length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  const getAudioTime = useCallback(() => player?.currentTime ?? 0, [player]);

  const getLevel = useCallback((id: string) => player?.level(id) ?? 0, [player]);

  const getPlayhead = useCallback(() => {
    const startTime = player?.startTime ?? null;
    const soundStart = player?.soundStartTime ?? null;
    if (!player || startTime === null || soundStart === null) return null;
    if (player.currentTime < soundStart) return null;
    return wrapTime(player.currentTime - startTime, player.loopDuration) / player.loopDuration;
  }, [player]);

  function changeVolume(id: string, volume: number) {
    remember("volume change", `volume:${id}`);
    player?.setVolume(id, volume);
    if (player) setTracks(player.getTracks());
  }

  function changeMuted(id: string, muted: boolean) {
    remember(muted ? "mute" : "unmute");
    player?.setMuted(id, muted);
    if (player) setTracks(player.getTracks());
  }

  function changeOffset(id: string, offset: number) {
    remember("move", `move:${id}`);
    player?.setOffset(id, offset);
    if (player) setTracks(player.getTracks());
  }

  function changeTrim(id: string, start: number, end: number) {
    remember("trim", `trim:${id}`);
    player?.setTrim(id, start, end);
    if (player) setTracks(player.getTracks());
  }

  function changeAudioStart(id: string, seconds: number) {
    remember("move", `move:${id}`);
    player?.setAudioStart(id, seconds);
    if (player) setTracks(player.getTracks());
  }

  function deleteLayer(id: string) {
    if (!player) return;
    const name = player.getTracks().find((track) => track.id === id)?.name ?? "layer";
    remember(`deleting ${name}`);
    player.removeLayer(id);
    setTracks(player.getTracks());
    setToast({ text: `Deleted ${name}`, action: { label: "Undo", run: undo } });
  }

  function syncHistoryFlags() {
    setCanUndo(historyRef.current.canUndo);
    setCanRedo(historyRef.current.canRedo);
  }

  /** Call just before changing the mix, so the change can be undone. */
  function remember(label: string, mergeKey: string | null = null) {
    if (!player) return;
    historyRef.current.remember(player.snapshot(), label, mergeKey);
    syncHistoryFlags();
  }

  /** Puts the mix in `state`, and renames saved layers on the server to match. */
  function applySnapshot(state: MixSnapshot) {
    if (!player) return;
    const names = new Map(player.getTracks().map((track) => [track.id, track.name]));
    player.restore(state);
    setTracks(player.getTracks());
    syncHistoryFlags();
    for (const track of state) {
      const saved = savedLayers[track.id];
      const before = names.get(track.id);
      if (saved && jamId && before !== undefined && before !== track.name) {
        renameLayer(jamId, saved.layerId, track.name).catch((err: unknown) =>
          setNotice({ kind: "error", text: `Couldn't rename: ${errorMessage(err)}` }),
        );
      }
    }
  }

  function undo() {
    if (!player || recordState.phase !== "idle") return;
    const step = historyRef.current.undo(player.snapshot());
    if (!step) return;
    applySnapshot(step.state);
    setToast({ text: `Undid ${step.label}`, action: { label: "Redo", run: redo } });
  }

  function redo() {
    if (!player || recordState.phase !== "idle") return;
    const step = historyRef.current.redo(player.snapshot());
    if (!step) return;
    applySnapshot(step.state);
    setToast({ text: `Redid ${step.label}`, action: { label: "Undo", run: undo } });
  }

  /** Whether the viewer may rename a track: their own unsaved ones, or saved ones they made or own. */
  function canRename(id: string): boolean {
    if (id === LOOP_TRACK_ID) return false;
    const saved = savedLayers[id];
    return !saved || isOwner || saved.authorId === session?.user.id;
  }

  async function renameTrack(id: string, typed: string) {
    if (!player) return;
    const name = typed.trim().slice(0, MAX_LAYER_NAME_LENGTH);
    const before = player.getTracks().find((track) => track.id === id)?.name;
    if (!name || before === undefined || name === before) return;
    remember(`renaming ${before}`);
    player.rename(id, name);
    setTracks(player.getTracks());
    const saved = savedLayers[id];
    if (!saved || !jamId) return;
    try {
      await renameLayer(jamId, saved.layerId, name);
    } catch (err) {
      player.rename(id, before);
      setTracks(player.getTracks());
      setNotice({ kind: "error", text: `Couldn't rename: ${errorMessage(err)}` });
    }
  }

  // ⌘Z / Ctrl+Z undoes, ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redoes. Inside a text
  // box the browser's own undo for the text wins.
  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  useEffect(() => {
    undoRef.current = undo;
    redoRef.current = redo;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) undoRef.current();
      else if ((key === "z" && event.shiftKey) || key === "y") redoRef.current();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const hint = listenOnly
    ? "The owner has let you listen to this jam, but not add layers."
    : playing
      ? "Wear headphones so the mic doesn't pick up the speakers."
      : "Press Record to record a layer after the count-in, or Play to listen.";

  return (
    <main className="page">
      <TopBar unsavedWork={hasUnsaved} />

      <header className="jam-hero">
        <JamCover
          jamId={jamId}
          coverUrl={coverUrl}
          canEdit={isOwner}
          onCoverUrlChange={setCoverUrl}
        />
        <div className="jam-hero-text">
          <h1 className="loop-title">{loop.title}</h1>
          {loop.ownerId && loop.ownerName && (
            <FollowButton
              userId={loop.ownerId}
              name={loop.ownerName}
              canFollow={Boolean(session) && !isOwner}
            />
          )}
          <p className="loop-meta">{`${bpm} BPM · ${signature} · ${bars} bars`}</p>
          {loop.isHidden && (
            <p className="player-status notice is-error">
              A moderator hid this jam. It's off Explore and its link doesn't work for others.
            </p>
          )}
        </div>
        <div className="jam-actions">
          {showSave && (
            <button
              type="button"
              className="play-button"
              onClick={() => void saveToServer()}
              disabled={
                !player ||
                save.phase === "saving" ||
                recordState.phase !== "idle" ||
                (jamId !== null && !session)
              }
            >
              {save.phase !== "saving"
                ? saveLabel
                : save.done < save.total
                  ? `Uploading ${save.done} of ${save.total}…`
                  : "Saving…"}
            </button>
          )}
          {shareUrl && isOwner && (
            <button type="button" className="toggle-button" onClick={() => setSharing(true)}>
              Share
            </button>
          )}
          {shareUrl && !isOwner && (
            <button
              type="button"
              className="toggle-button"
              onClick={() => void copyShareLink(shareUrl)}
            >
              {copied ? "Link copied" : "Copy link"}
            </button>
          )}
          <MoreMenu label="More actions" items={moreActions} />
        </div>
      </header>

      <section className="studio" aria-label="Player and mix">
        <div className="transport" role="group" aria-label="Loop player">
          <button
            type="button"
            className="transport-play"
            aria-label={playing ? "Stop" : "Play"}
            onClick={() => void togglePlay()}
            disabled={!player}
          >
            {playing ? (
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
              </svg>
            )}
          </button>
          {loadError || !player ? (
            <p className="lcd lcd-message" role="status">
              {loadError ? `Couldn't load the loop: ${loadError}` : "Loading loop…"}
            </p>
          ) : (
            // Like a drum machine's display. Not a live region: it changes
            // many times a second, which a screen reader would read out.
            <div className="lcd">
              <span className="lcd-cell">
                <span className="lcd-value">{bpm}</span>
                <span className="lcd-label">BPM</span>
              </span>
              <span className="lcd-cell">
                <span className="lcd-value">
                  {progress ? `${progress.position.bar}.${progress.position.beat}` : "1.1"}
                </span>
                <span className="lcd-label">{`Bar of ${bars}`}</span>
              </span>
              <span className="lcd-cell">
                <span className="lcd-value">{formatElapsed(progress?.elapsedSeconds ?? 0)}</span>
                <span className="lcd-label">Time</span>
              </span>
            </div>
          )}
          <Metronome beatsPerBar={beatsPerBar} activeBeat={progress?.position.beat ?? null} />
          <button
            type="button"
            className="toggle-button transport-click"
            aria-pressed={metronome}
            onClick={toggleMetronome}
            disabled={!player}
          >
            Click
          </button>
        </div>
        <div className="studio-body">
          <div className="section-heading">
            <div className="mix-title">
              <h2 className="section-title">Mix</h2>
              <button
                type="button"
                className="icon-button is-quiet"
                aria-label="Undo"
                title="Undo (⌘Z or Ctrl+Z)"
                disabled={!canUndo || recordState.phase !== "idle"}
                onClick={undo}
              >
                <UndoIcon />
              </button>
              <button
                type="button"
                className="icon-button is-quiet"
                aria-label="Redo"
                title="Redo (⇧⌘Z or Ctrl+Y)"
                disabled={!canRedo || recordState.phase !== "idle"}
                onClick={redo}
              >
                <UndoIcon flip />
              </button>
            </div>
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
                disabled={!player || listenOnly || uploading || recordState.phase !== "idle"}
              >
                {uploading ? "Adding…" : "Upload"}
              </button>
              <button
                type="button"
                className="record-button is-primary"
                onClick={() => void record()}
                disabled={!player || listenOnly || recordState.phase !== "idle"}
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
                getLevel={getLevel}
                fixedTrackIds={[LOOP_TRACK_ID]}
                onVolumeChange={changeVolume}
                onMutedChange={changeMuted}
                onOffsetChange={changeOffset}
                onTrimChange={changeTrim}
                onAudioStartChange={changeAudioStart}
                onDelete={deleteLayer}
                onRename={(id, name) => void renameTrack(id, name)}
                canRename={canRename}
                reviews={reviews}
                {...(isOwner ? { onReview: (id, status) => void reviewTrack(id, status) } : {})}
              />
              {tracks.length > 1 && (
                <p className="player-status">
                  Drag a layer to move its audio, or drag the two handles to choose where it plays.
                  A recording wraps round the loop as it moves. An upload slides along the song
                  instead: drag it left to bring in later parts, or use the box in the song strip.
                  Hold Shift to snap to beats. Double-click a layer to reset it, and ⌘Z or Ctrl+Z
                  undoes any change.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {shareUrl && jamId && isOwner && (
        <SharePanel
          jamId={jamId}
          title={loop.title}
          shareUrl={shareUrl}
          initialAccess={loop.access ?? "link"}
          open={sharing}
          onClose={() => setSharing(false)}
        />
      )}
      {loop.jamId && session && !isOwner && (
        <ReportJam jamId={loop.jamId} open={reporting} onClose={() => setReporting(false)} />
      )}
      {toast && <Toast message={toast} onDone={hideToast} />}
    </main>
  );
}
