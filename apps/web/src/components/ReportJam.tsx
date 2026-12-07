// "Report" on someone else's jam: pick a reason, add a note if you like,
// and it goes to the moderators.
import { useState } from "react";
import type { FormEvent } from "react";
import { MAX_REPORT_DETAILS_LENGTH } from "@jamclef/shared";
import type { ReportReason } from "@jamclef/shared";
import { reportJam } from "../api/jamApi";

const REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Spam or advertising" },
  { value: "offensive", label: "Offensive or hateful" },
  { value: "copyright", label: "Uses someone else's music without permission" },
  { value: "other", label: "Something else" },
];

type State =
  { phase: "closed" | "open" | "sending" | "sent" } | { phase: "error"; message: string };

export function ReportJam({ jamId }: { jamId: string }) {
  const [state, setState] = useState<State>({ phase: "closed" });
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");

  async function send(event: FormEvent) {
    event.preventDefault();
    setState({ phase: "sending" });
    try {
      const note = details.trim();
      await reportJam(jamId, note ? { reason, details: note } : { reason });
      setState({ phase: "sent" });
    } catch (err) {
      setState({ phase: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  if (state.phase === "sent") {
    return (
      <p className="player-status" role="status">
        Thanks. A moderator will take a look.
      </p>
    );
  }

  if (state.phase === "closed") {
    return (
      <button type="button" className="text-button" onClick={() => setState({ phase: "open" })}>
        Report this jam
      </button>
    );
  }

  return (
    <form className="report-form" onSubmit={(event) => void send(event)}>
      <fieldset className="source-options">
        <legend>What's wrong with this jam?</legend>
        {REASONS.map((option) => (
          <label key={option.value} className="report-reason">
            <input
              type="radio"
              name="report-reason"
              value={option.value}
              checked={reason === option.value}
              onChange={() => setReason(option.value)}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <label className="field">
        More details (optional)
        <textarea
          rows={3}
          maxLength={MAX_REPORT_DETAILS_LENGTH}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
        />
      </label>
      {state.phase === "error" && (
        <p className="player-status notice is-error" role="status">
          {state.message}
        </p>
      )}
      <div className="player-controls">
        <button type="submit" className="toggle-button" disabled={state.phase === "sending"}>
          {state.phase === "sending" ? "Sending…" : "Send report"}
        </button>
        <button type="button" className="text-button" onClick={() => setState({ phase: "closed" })}>
          Cancel
        </button>
      </div>
    </form>
  );
}
