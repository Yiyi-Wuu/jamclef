// Setting up a new jam: its title, tempo and length, and what the loop
// starts as. Then the normal editor opens with that loop.
import { useEffect, useRef, useState } from "react";
import { loopTimingSchema, MAX_TITLE_LENGTH } from "@jamclef/shared";
import { App } from "./App";
import { generateBeat } from "./audio/beatGenerator";
import { fitToLength, loopFramesFor, NEW_LOOP_SAMPLE_RATE, silentLoop } from "./audio/newLoop";
import type { LoopTiming } from "./audio/timing";
import { MAX_UPLOAD_BYTES } from "./audio/uploadLayer";
import { channelsOf, encodeWav } from "./audio/wav";
import { TopBar } from "./components/TopBar";
import type { LoopInfo } from "./loops";

type Source = "beat" | "empty" | "upload";

const SOURCES: { value: Source; label: string; hint: string }[] = [
  { value: "beat", label: "Random beat", hint: "A drum loop made for you. Shuffle for another." },
  { value: "empty", label: "Empty", hint: "Just the click. Record your own parts on top." },
  { value: "upload", label: "Upload a loop", hint: "Your own audio, cut to the loop's length." },
];

function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** The loop's audio as channels at NEW_LOOP_SAMPLE_RATE. */
async function loopChannels(
  source: Source,
  timing: LoopTiming,
  seed: number,
  file: File | null,
): Promise<Float32Array[]> {
  if (source === "beat") return [generateBeat(timing, NEW_LOOP_SAMPLE_RATE, seed)];
  if (source === "empty") return [silentLoop(timing)];
  if (!file) throw new Error("Choose a file to use as the loop.");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("That file is too big.");
  // An offline context decodes without playing anything, resampled to our rate.
  const decoder = new OfflineAudioContext(1, 1, NEW_LOOP_SAMPLE_RATE);
  const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
  return fitToLength(channelsOf(buffer), loopFramesFor(timing, NEW_LOOP_SAMPLE_RATE));
}

export function NewJam() {
  const [title, setTitle] = useState("Untitled jam");
  const [bpm, setBpm] = useState(120);
  const [beatsPerBar, setBeatsPerBar] = useState(4);
  const [bars, setBars] = useState(4);
  const [source, setSource] = useState<Source>("beat");
  const [seed, setSeed] = useState(newSeed);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [loop, setLoop] = useState<LoopInfo | null>(null);
  const previewRef = useRef<AudioContext | null>(null);

  const timing = { bpm, beatsPerBar, bars };
  const check = loopTimingSchema.safeParse(timing);
  const timingProblem = check.success
    ? null
    : (check.error.issues[0]?.message ?? "Check the timing");

  function stopPreview() {
    void previewRef.current?.close();
    previewRef.current = null;
    setPreviewing(false);
  }

  // Any change to the beat stops the preview, and so does leaving the page.
  useEffect(() => stopPreview, [bpm, beatsPerBar, bars, source, seed]);

  async function togglePreview() {
    if (previewing) return stopPreview();
    const context = new AudioContext({ sampleRate: NEW_LOOP_SAMPLE_RATE });
    previewRef.current = context;
    const samples = generateBeat(timing, NEW_LOOP_SAMPLE_RATE, seed);
    const buffer = context.createBuffer(1, samples.length, NEW_LOOP_SAMPLE_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const player = context.createBufferSource();
    player.buffer = buffer;
    player.loop = true;
    player.connect(context.destination);
    player.start();
    setPreviewing(true);
  }

  async function start() {
    if (timingProblem) return;
    stopPreview();
    setBusy(true);
    setError(null);
    try {
      const channels = await loopChannels(source, timing, seed, file);
      const url = URL.createObjectURL(encodeWav(channels, NEW_LOOP_SAMPLE_RATE));
      setLoop({ title: title.trim() || "Untitled jam", url, timing });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  if (loop) return <App loop={loop} />;

  return (
    <main className="page">
      <TopBar current="mine" />

      <form
        className="player new-jam"
        aria-label="New jam"
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <h2 className="section-title">New jam</h2>

        <label className="field">
          Title
          <input
            value={title}
            maxLength={MAX_TITLE_LENGTH}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div className="field-row">
          <label className="field">
            BPM
            <input
              type="number"
              min={30}
              max={300}
              value={bpm}
              onChange={(event) => setBpm(Number(event.target.value))}
            />
          </label>
          <label className="field">
            Beats per bar
            <input
              type="number"
              min={1}
              max={16}
              value={beatsPerBar}
              onChange={(event) => setBeatsPerBar(Number(event.target.value))}
            />
          </label>
          <label className="field">
            Bars
            <input
              type="number"
              min={1}
              max={64}
              value={bars}
              onChange={(event) => setBars(Number(event.target.value))}
            />
          </label>
        </div>
        {timingProblem && <p className="player-status notice is-error">{timingProblem}</p>}

        <fieldset className="source-options">
          <legend>Start with</legend>
          {SOURCES.map((option) => (
            <label key={option.value} className="source-option">
              <input
                type="radio"
                name="source"
                value={option.value}
                checked={source === option.value}
                onChange={() => setSource(option.value)}
              />
              <span>
                <span className="source-label">{option.label}</span>
                <span className="source-hint">{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {source === "beat" && (
          <div className="player-controls">
            <button
              type="button"
              className="toggle-button"
              aria-pressed={previewing}
              onClick={() => void togglePreview()}
              disabled={timingProblem !== null}
            >
              {previewing ? "Stop" : "Listen"}
            </button>
            <button type="button" className="toggle-button" onClick={() => setSeed(newSeed())}>
              Shuffle
            </button>
          </div>
        )}

        {source === "upload" && (
          <label className="field">
            Audio file
            <input
              type="file"
              accept="audio/*"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
        )}

        {error && (
          <p className="player-status notice is-error" role="status">
            {error}
          </p>
        )}

        <div className="player-controls">
          <button type="submit" className="play-button" disabled={busy || timingProblem !== null}>
            {busy ? "Preparing…" : "Start jam"}
          </button>
          <a href="/">Cancel</a>
        </div>
      </form>
    </main>
  );
}
