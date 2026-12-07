// For moderators: jams people reported, with Hide and Dismiss.
import { useEffect, useState } from "react";
import type { ModerateJamRequest, ReportedJam, ReportReason } from "@jamclef/shared";
import { listReportedJams, moderateJam } from "./api/jamApi";
import { TopBar } from "./components/TopBar";
import { jamPath } from "./jamPath";

const REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam",
  offensive: "Offensive",
  copyright: "Copyright",
  other: "Other",
};

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

type PageState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; jams: ReportedJam[] };

export function ModerationPage() {
  const [state, setState] = useState<PageState>({ phase: "loading" });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listReportedJams().then(
      ({ jams }) => !cancelled && setState({ phase: "ready", jams }),
      (err: unknown) =>
        !cancelled &&
        setState({ phase: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function act(jamId: string, action: ModerateJamRequest["action"]) {
    setBusyId(jamId);
    setActionError(null);
    try {
      await moderateJam(jamId, action);
      // Both actions close the jam's reports, so it leaves the list.
      setState((current) =>
        current.phase === "ready"
          ? { phase: "ready", jams: current.jams.filter((jam) => jam.id !== jamId) }
          : current,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="page">
      <TopBar />
      <h1 className="page-title">Moderation</h1>
      <section className="player" aria-label="Reported jams">
        {state.phase === "loading" && (
          <p className="player-status" role="status">
            Loading…
          </p>
        )}
        {state.phase === "error" && (
          <p className="player-status notice is-error" role="status">
            {state.message}
          </p>
        )}
        {state.phase === "ready" && state.jams.length === 0 && (
          <p className="player-status">No open reports. All clear.</p>
        )}
        {actionError && (
          <p className="player-status notice is-error" role="status">
            {actionError}
          </p>
        )}
        {state.phase === "ready" && state.jams.length > 0 && (
          <ul className="jam-list">
            {state.jams.map((jam) => (
              <li key={jam.id} className="reported-jam">
                <div className="reported-jam-head">
                  <a className="jam-card-title" href={jamPath(jam.id)}>
                    {jam.title}
                  </a>
                  <span className="jam-card-details">
                    {`by ${jam.owner.name} · ${jam.isPublic ? "On Explore" : "Link only"}${
                      jam.isHidden ? " · Hidden" : ""
                    } · ${jam.reports.length} ${jam.reports.length === 1 ? "report" : "reports"}`}
                  </span>
                </div>
                <ul className="report-list">
                  {jam.reports.map((report) => (
                    <li key={report.id}>
                      <strong>{REASON_LABELS[report.reason]}</strong>
                      {` · ${report.reporter.name} · ${DATE.format(new Date(report.createdAt))}`}
                      {report.details && <p className="report-details">{report.details}</p>}
                    </li>
                  ))}
                </ul>
                <div className="player-controls">
                  <button
                    type="button"
                    className="toggle-button"
                    disabled={busyId === jam.id}
                    onClick={() => void act(jam.id, "hide")}
                  >
                    Hide jam
                  </button>
                  <button
                    type="button"
                    className="toggle-button"
                    disabled={busyId === jam.id}
                    onClick={() => void act(jam.id, "dismiss")}
                  >
                    Dismiss reports
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
