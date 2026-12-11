// One list of jams with "Load more": the viewer's own, the ones they've
// added layers to, everyone's public jams, or the feed.
import { useCallback, useEffect, useState } from "react";
import type { JamListKind, JamSummary } from "@jamclef/shared";
import { exploreJams, feedJams, listJams } from "../api/jamApi";
import { jamPath } from "../jamPath";
import { hasSound, MiniWaveform } from "./MiniWaveform";

type ListState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; jams: JamSummary[]; nextCursor: string | null; loadingMore: boolean };

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** The small print under a jam's title. */
export function jamDetails(jam: JamSummary, kind: JamListKind): string {
  const { bpm, beatsPerBar, bars } = jam.timing;
  const parts = [`${bpm} BPM · ${beatsPerBar}/4 · ${plural(bars, "bar")}`];
  if (kind !== "owner") parts.unshift(`by ${jam.owner.name}`);
  parts.push(DATE.format(new Date(jam.createdAt)));
  if (kind === "owner" && jam.isHidden) parts.push("Hidden by a moderator");
  else if (kind === "owner" && jam.isPublic) parts.push("On Explore");
  return parts.join(" · ");
}

/** What's going on with the layers, or null when there's nothing to say. */
export function layerNews(jam: JamSummary, kind: JamListKind): string | null {
  if (kind === "public" || kind === "feed") return plural(jam.approvedLayers, "layer");
  if (kind === "owner") {
    const layers = plural(jam.approvedLayers, "layer");
    return jam.pendingLayers > 0 ? `${layers} · ${jam.pendingLayers} waiting for you` : layers;
  }
  const yours = [
    jam.approvedLayers > 0 && `${jam.approvedLayers} approved`,
    jam.pendingLayers > 0 && `${jam.pendingLayers} waiting`,
    jam.declinedLayers > 0 && `${jam.declinedLayers} declined`,
  ].filter(Boolean);
  return yours.length > 0 ? `Your layers: ${yours.join(", ")}` : null;
}

export function JamSection({
  kind,
  title,
  empty,
}: {
  kind: JamListKind;
  title: string;
  empty: string;
}) {
  const [state, setState] = useState<ListState>({ phase: "loading" });

  /** Adds a page of jams after the ones already shown (none for the first page). */
  const addPage = useCallback(
    (cursor?: string) =>
      (kind === "public"
        ? exploreJams(cursor)
        : kind === "feed"
          ? feedJams(cursor)
          : listJams(kind, cursor)
      ).then(
        (page) =>
          (current: ListState): ListState => ({
            phase: "ready",
            jams: [...(cursor && current.phase === "ready" ? current.jams : []), ...page.jams],
            nextCursor: page.nextCursor,
            loadingMore: false,
          }),
        (err: unknown) => (): ListState => ({
          phase: "error",
          message: err instanceof Error ? err.message : String(err),
        }),
      ),
    [kind],
  );

  useEffect(() => {
    let cancelled = false;
    void addPage().then((update) => {
      if (!cancelled) setState(update);
    });
    return () => {
      cancelled = true;
    };
  }, [addPage]);

  async function loadMore() {
    if (state.phase !== "ready" || !state.nextCursor) return;
    setState({ ...state, loadingMore: true });
    setState(await addPage(state.nextCursor));
  }

  return (
    <section className="player" aria-label={title}>
      <h2 className="section-title">{title}</h2>
      {state.phase === "loading" && (
        <p className="player-status" role="status">
          Loading…
        </p>
      )}
      {state.phase === "error" && (
        <p className="player-status notice is-error" role="status">
          {`Couldn't load these jams: ${state.message}`}
        </p>
      )}
      {state.phase === "ready" && state.jams.length === 0 && (
        <p className="player-status">{empty}</p>
      )}
      {state.phase === "ready" && state.jams.length > 0 && (
        <ul className="jam-list">
          {state.jams.map((jam) => {
            const news = layerNews(jam, kind);
            return (
              <li key={jam.id}>
                <a className={`jam-card${jam.coverUrl ? " has-cover" : ""}`} href={jamPath(jam.id)}>
                  {jam.coverUrl && (
                    <img className="jam-card-cover" src={jam.coverUrl} alt="" loading="lazy" />
                  )}
                  <span className="jam-card-title">{jam.title}</span>
                  {hasSound(jam.waveform) && <MiniWaveform peaks={jam.waveform} />}
                  <span className="jam-card-details">{jamDetails(jam, kind)}</span>
                  {news && (
                    <span
                      className={
                        kind === "owner" && jam.pendingLayers > 0
                          ? "jam-card-news is-waiting"
                          : "jam-card-news"
                      }
                    >
                      {news}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {state.phase === "ready" && state.nextCursor && (
        <button
          type="button"
          className="toggle-button"
          onClick={() => void loadMore()}
          disabled={state.loadingMore}
        >
          {state.loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
    </section>
  );
}
