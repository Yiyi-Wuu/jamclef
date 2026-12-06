// The page for a share link: loads the jam from the API, then shows it in the
// normal player.
import { useEffect, useState } from "react";
import { getJam } from "./api/jamApi";
import { App } from "./App";
import { AccountMenu } from "./components/AccountMenu";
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
          loop: { title: jam.title, url: jam.audioUrl, timing: jam.timing, layers: jam.layers },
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
      <header className="page-header">
        <h1>JamClef</h1>
        <AccountMenu />
      </header>
      <section className="player">
        <p className="player-status" role="status">
          {state.phase === "loading" ? "Loading jam…" : `Couldn't open this jam: ${state.message}`}
        </p>
        {state.phase === "error" && <a href="/">Start a new jam</a>}
      </section>
    </main>
  );
}
