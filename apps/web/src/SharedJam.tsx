// The page for a share link: loads the jam from the API, then shows it in the
// normal player.
import { useEffect, useState } from "react";
import { getJam } from "./api/jamApi";
import { App } from "./App";
import { TopBar } from "./components/TopBar";
import type { LoopInfo } from "./loops";

type LoadState =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; loop: LoopInfo };

export function SharedJam({ jamId }: { jamId: string }) {
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    getJam(jamId)
      .then((jam) => {
        if (cancelled) return;
        setState({
          phase: "ready",
          loop: {
            title: jam.title,
            url: jam.audioUrl,
            flacUrl: jam.flacUrl,
            loudnessLufs: jam.loudnessLufs,
            coverUrl: jam.coverUrl,
            timing: jam.timing,
            jamId: jam.id,
            ownerId: jam.owner.id,
            ownerName: jam.owner.name,
            access: jam.access,
            canAddLayers: jam.canAddLayers,
            isHidden: jam.isHidden,
            layers: jam.layers,
          },
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [jamId]);

  if (state.phase === "ready") return <App loop={state.loop} />;

  return (
    <main className="page">
      <TopBar />
      <section className="player">
        <p className="player-status" role="status">
          {state.phase === "loading" ? "Loading jam…" : `Couldn't open this jam: ${state.message}`}
        </p>
        {state.phase === "error" && <a href="/">Back to your jams</a>}
      </section>
    </main>
  );
}
