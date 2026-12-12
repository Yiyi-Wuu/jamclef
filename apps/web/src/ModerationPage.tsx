// For moderators: jams people reported, with Hide and Dismiss, and jams
// already hidden, with Unhide.
import { useEffect, useState } from "react";
import type {
  HiddenJam,
  JamAccess,
  ModerateJamRequest,
  ReportedJam,
  ReportReason,
} from "@jamclef/shared";
import { listHiddenJams, listReportedJams, moderateJam } from "./api/jamApi";
import { TopBar } from "./components/TopBar";
import { jamPath } from "./jamPath";

const REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam",
  offensive: "Offensive",
  copyright: "Copyright",
  other: "Other",
};

const ACCESS_LABEL: Record<JamAccess, string> = {
  public: "On Explore",
  link: "Link only",
  private: "Restricted",
};

const DATE = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

type PageState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; reported: ReportedJam[]; hidden: HiddenJam[] };

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function ModerationPage() {
  const [state, setState] = useState<PageState>({ phase: "loading" });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listReportedJams(), listHiddenJams()]).then(
      ([reported, hidden]) =>
        !cancelled && setState({ phase: "ready", reported: reported.jams, hidden: hidden.jams }),
      (err: unknown) => !cancelled && setState({ phase: "error", message: messageOf(err) }),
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
      setState((current) => {
        if (current.phase !== "ready") return current;
        // Hide and Dismiss close the jam's reports, so it leaves the reported
        // list. Hide also puts it at the top of the hidden list; Unhide takes
        // it off.
        const reported = current.reported.filter((jam) => jam.id !== jamId);
        let hidden = current.hidden.filter((jam) => jam.id !== jamId);
        const justHidden = current.reported.find((jam) => jam.id === jamId);
        if (action === "hide" && justHidden) {
          const { id, title, owner } = justHidden;
          hidden = [{ id, title, owner, hiddenAt: new Date().toISOString() }, ...hidden];
        }
        return { phase: "ready", reported, hidden };
      });
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="page">
      <TopBar />
      <h1 className="page-title">Moderation</h1>
      {state.phase === "loading" && (
        <section className="player">
          <p className="player-status" role="status">
            Loading…
          </p>
        </section>
      )}
      {state.phase === "error" && (
        <section className="player">
          <p className="player-status notice is-error" role="status">
            {state.message}
          </p>
        </section>
      )}
      {actionError && (
        <p className="player-status notice is-error" role="status">
          {actionError}
        </p>
      )}

      {state.phase === "ready" && (
        <>
          <section className="player" aria-labelledby="reported-title">
            <h2 id="reported-title" className="section-title">
              Reported jams
            </h2>
            {state.reported.length === 0 && (
              <p className="player-status">No open reports. All clear.</p>
            )}
            {state.reported.length > 0 && (
              <ul className="jam-list">
                {state.reported.map((jam) => (
                  <li key={jam.id} className="reported-jam">
                    <div className="reported-jam-head">
                      <a className="jam-card-title" href={jamPath(jam.id)}>
                        {jam.title}
                      </a>
                      <span className="jam-card-details">
                        {`by ${jam.owner.name} · ${ACCESS_LABEL[jam.access]}${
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

          <section className="player" aria-labelledby="hidden-title">
            <h2 id="hidden-title" className="section-title">
              Hidden jams
            </h2>
            {state.hidden.length === 0 && <p className="player-status">No hidden jams</p>}
            {state.hidden.length > 0 && (
              <ul className="jam-list">
                {state.hidden.map((jam) => (
                  <li key={jam.id} className="reported-jam">
                    <div className="reported-jam-head">
                      <a className="jam-card-title" href={jamPath(jam.id)}>
                        {jam.title}
                      </a>
                      <span className="jam-card-details">
                        {`by ${jam.owner.name} · hidden ${DATE.format(new Date(jam.hiddenAt))}`}
                      </span>
                    </div>
                    <div className="player-controls">
                      <button
                        type="button"
                        className="toggle-button"
                        disabled={busyId === jam.id}
                        onClick={() => void act(jam.id, "unhide")}
                      >
                        Unhide
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
