// Measuring recording latency: plays chirps, records them, and saves how late
// they came back for this microphone. A slider allows fine-tuning by hand.
import { useEffect, useRef, useState } from "react";
import { CALIBRATION_CLICKS } from "./audio/calibrationSignal";
import type { CalibrationRun } from "./audio/runCalibration";
import { runCalibration } from "./audio/runCalibration";
import {
  clearLatency,
  loadLatency,
  saveLatency,
  type SavedLatency,
} from "./audio/calibrationStore";
import { TakeRecorder } from "./audio/TakeRecorder";
import { TopBar } from "./components/TopBar";

const SLIDER_MIN_MS = -50;
const SLIDER_MAX_MS = 400;

type Phase =
  | { name: "idle" }
  | { name: "opening" }
  | { name: "ready" }
  | { name: "testing" }
  | { name: "done"; run: CalibrationRun }
  | { name: "error"; message: string };

function ms(seconds: number): string {
  return `${Math.round(seconds * 1000)} ms`;
}

function failureText(run: CalibrationRun): string {
  if (run.result.ok) return "";
  if (run.result.reason === "too-few-clicks") {
    return `Only ${run.clicksFound} of ${run.clicksPlayed} chirps were heard. Turn the volume up, use speakers rather than headphones, and try again.`;
  }
  return "The chirps came back at different delays. Try somewhere quieter, and keep still while it runs.";
}

export function CalibrationPage() {
  const [phase, setPhase] = useState<Phase>({ name: "idle" });
  const [saved, setSaved] = useState<SavedLatency | null>(null);
  const [sliderMs, setSliderMs] = useState(0);
  const [micOpen, setMicOpen] = useState(false);
  const contextRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<TakeRecorder | null>(null);

  // Release the microphone when leaving the page.
  useEffect(
    () => () => {
      recorderRef.current?.close();
      void contextRef.current?.close();
    },
    [],
  );

  function showSaved(latency: SavedLatency | null) {
    setSaved(latency);
    if (latency) setSliderMs(Math.round(latency.latencySeconds * 1000));
  }

  async function openMicrophone() {
    setPhase({ name: "opening" });
    try {
      const context = new AudioContext();
      contextRef.current = context;
      const recorder = await TakeRecorder.create(context);
      recorderRef.current = recorder;
      showSaved(loadLatency(localStorage, recorder.deviceId));
      setMicOpen(true);
      setPhase({ name: "ready" });
    } catch (err) {
      setPhase({ name: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  async function runTest() {
    const context = contextRef.current;
    const recorder = recorderRef.current;
    if (!context || !recorder) return;
    setPhase({ name: "testing" });
    try {
      await context.resume();
      const run = await runCalibration(context, recorder);
      if (run.result.ok) {
        showSaved(
          saveLatency(localStorage, recorder.deviceId, run.result.latencySeconds, "measured"),
        );
      }
      setPhase({ name: "done", run });
    } catch (err) {
      setPhase({ name: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  function saveSlider() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    showSaved(saveLatency(localStorage, recorder.deviceId, sliderMs / 1000, "manual"));
  }

  function reset() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    clearLatency(localStorage, recorder.deviceId);
    setSaved(null);
    setSliderMs(0);
  }

  return (
    <main className="page">
      <TopBar />
      <h1 className="page-title">Recording latency</h1>

      <section className="player" aria-labelledby="test-title">
        <h2 id="test-title" className="section-title">
          Measure it
        </h2>
        <p className="player-status">
          Sound takes a little time to leave your speakers and come back through your microphone.
          This test plays {CALIBRATION_CLICKS} short chirps and times them, so your layers land on
          the beat.
        </p>
        <ul className="calibration-tips">
          <li>Use speakers, or hold your headphones right next to the microphone.</li>
          <li>Turn the volume up and keep the room quiet.</li>
          <li>Run it again if you change your microphone, speakers or headphones.</li>
        </ul>

        <div className="player-controls">
          {!micOpen ? (
            <button
              type="button"
              className="play-button"
              onClick={() => void openMicrophone()}
              disabled={phase.name === "opening"}
            >
              {phase.name === "opening" ? "Opening microphone…" : "Use my microphone"}
            </button>
          ) : (
            <button
              type="button"
              className="play-button"
              onClick={() => void runTest()}
              disabled={phase.name === "testing"}
            >
              {phase.name === "testing" ? "Listening…" : "Run the test"}
            </button>
          )}
        </div>

        {phase.name === "done" && phase.run.result.ok && (
          <p className="player-status notice is-success" role="status">
            {`Measured ${ms(phase.run.result.latencySeconds)} (heard ${phase.run.clicksFound} of ${phase.run.clicksPlayed} chirps, give or take ${ms(phase.run.result.spreadSeconds)}). Saved for this microphone.`}
          </p>
        )}
        {phase.name === "done" && !phase.run.result.ok && (
          <p className="player-status notice is-error" role="status">
            {failureText(phase.run)}
          </p>
        )}
        {phase.name === "error" && (
          <p className="player-status notice is-error" role="status">
            {phase.message}
          </p>
        )}
      </section>

      {micOpen && (
        <section className="player" aria-labelledby="manual-title">
          <h2 id="manual-title" className="section-title">
            Fine-tune by hand
          </h2>
          <p className="player-status">
            {saved
              ? `Saved for this microphone: ${ms(saved.latencySeconds)} (${saved.method === "measured" ? "measured" : "set by hand"}).`
              : "Nothing saved for this microphone yet, so the browser's own estimate is used."}
          </p>
          <p className="player-status">
            If your layers sound behind the beat, move it right. If they sound ahead, move it left.
          </p>
          <label className="field">
            {`Latency: ${sliderMs} ms`}
            <input
              type="range"
              min={SLIDER_MIN_MS}
              max={SLIDER_MAX_MS}
              step={1}
              value={sliderMs}
              onChange={(event) => setSliderMs(Number(event.target.value))}
            />
          </label>
          <div className="player-controls">
            <button type="button" className="toggle-button" onClick={saveSlider}>
              Save
            </button>
            {saved && (
              <button type="button" className="text-button" onClick={reset}>
                Forget saved latency
              </button>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
