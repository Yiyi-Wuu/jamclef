// One list of jams with "Load more": the viewer's own, the ones they've
// added layers to, everyone's public jams, or the feed.
import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { timeSignature } from "@jamclef/shared";
import type { JamListKind, JamSearch, JamSummary } from "@jamclef/shared";
import { exploreJams, feedJams, listJams } from "../api/jamApi";
import { jamPath } from "../jamPath";
import { hasSound, MiniWaveform } from "./MiniWaveform";
import { jamColor } from "./trackColor";

type ListState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; jams: JamSummary[]; nextCursor: string | null; loadingMore: boolean };

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** How an owner's list marks jams that aren't simply link-only. */
const ACCESS_NOTE = { public: "On Explore", private: "Restricted" } as const;

/** The small print under a jam's title. */
export function jamDetails(jam: JamSummary, kind: JamListKind): string {
  const { bpm, bars } = jam.timing;
  const parts = [`${bpm} BPM · ${timeSignature(jam.timing)} · ${plural(bars, "bar")}`];
  if (kind !== "owner") parts.unshift(`by ${jam.owner.name}`);
  parts.push(DATE.format(new Date(jam.createdAt)));
  if (kind === "owner" && jam.isHidden) parts.push("Hidden by a moderator");
  else if (kind === "owner" && jam.access !== "link") parts.push(ACCESS_NOTE[jam.access]);
  return parts.join(" · ");
}

/** What's going on with the layers, or null when there's nothing to say. */
export function layerNews(jam: JamSummary, kind: JamListKind): string | null {
  if (kind === "public" || kind === "feed" || kind === "shared") {
    return plural(jam.approvedLayers, "layer");
  }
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
  search,
  hideWhenEmpty = false,
}: {
  kind: JamListKind;
  title: string;
  empty: string;
  /** Leave the whole section out when it has no jams, for lists most people never use. */
  hideWhenEmpty?: boolean;
  /** For the public list: what to search for. Keep the same object until it changes. */
  search?: JamSearch;
}) {
  const [state, setState] = useState<ListState>({ phase: "loading" });

  /** Adds a page of jams after the ones already shown (none for the first page). */
  const addPage = useCallback(
    (cursor?: string) =>
      (kind === "public"
        ? exploreJams(cursor, search)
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
    [kind, search],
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

  if (hideWhenEmpty && state.phase === "ready" && state.jams.length === 0) return null;

  return (
    <section className="jam-section" aria-label={title}>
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
        <ul className="jam-grid">
          {state.jams.map((jam) => (
            <li key={jam.id}>
              <JamTile jam={jam} kind={kind} />
            </li>
          ))}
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

/**
 * One jam as a square tile: its cover, or a cassette tape in the jam's own
 * color with its waveform on the label, and the title and details underneath.
 */
function JamTile({ jam, kind }: { jam: JamSummary; kind: JamListKind }) {
  const news = layerNews(jam, kind);
  const waiting = kind === "owner" && jam.pendingLayers > 0;
  return (
    <a
      className="jam-tile"
      href={jamPath(jam.id)}
      style={{ "--track-color": jamColor(jam.id) } as CSSProperties}
    >
      <span className={jam.coverUrl ? "jam-tile-art" : "jam-tile-art is-waveform"}>
        {jam.coverUrl ? (
          <img src={jam.coverUrl} alt="" loading="lazy" />
        ) : (
          <span className="cassette" aria-hidden="true">
            <span className="cassette-label">
              {hasSound(jam.waveform) && <MiniWaveform peaks={jam.waveform} />}
            </span>
            <span className="cassette-reels">
              <span />
              <span />
            </span>
          </span>
        )}
        {waiting && <span className="jam-tile-badge">{`${jam.pendingLayers} waiting`}</span>}
      </span>
      <span className="jam-tile-title">{jam.title}</span>
      <span className="jam-tile-details">{jamDetails(jam, kind)}</span>
      {news && <span className="jam-tile-news">{news}</span>}
    </a>
  );
}
