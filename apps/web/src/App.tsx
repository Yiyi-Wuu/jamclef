import { useEffect, useState } from "react";
import { loadAudio } from "./audio/loadAudio";
import { LoopPlayer } from "./audio/LoopPlayer";
import { useLoopPosition } from "./audio/useLoopPosition";
import { Metronome } from "./components/Metronome";
import { SAMPLE_LOOP } from "./loops";

function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function App() {
  const loop = SAMPLE_LOOP;
  const { bpm, beatsPerBar, bars } = loop.timing;

  const [player, setPlayer] = useState<LoopPlayer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const progress = useLoopPosition(player, loop.timing, playing);

  // Load the loop once when the page opens.
  useEffect(() => {
    const context = new AudioContext();
    let cancelled = false;

    loadAudio(context, loop.url)
      .then((buffer) => {
        if (!cancelled) setPlayer(new LoopPlayer(context, buffer));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    // Leaving the page closes the audio context, which also stops playback.
    return () => {
      cancelled = true;
      void context.close();
    };
  }, [loop.url]);

  async function togglePlay() {
    if (!player) return;
    if (player.isPlaying) {
      player.stop();
      setPlaying(false);
    } else {
      await player.play();
      setPlaying(true);
    }
  }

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
            {error
              ? `Couldn't load the loop: ${error}`
              : !player
                ? "Loading loop…"
                : progress
                  ? `Playing for ${formatElapsed(progress.elapsedSeconds)}`
                  : "Ready"}
          </span>
        </div>
      </section>
    </main>
  );
}
