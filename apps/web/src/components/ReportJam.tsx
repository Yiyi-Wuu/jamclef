// Reporting someone else's jam, in a window opened from the jam's "⋯" menu:
// pick a reason, add a note if you like, and it goes to the moderators.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { MAX_REPORT_DETAILS_LENGTH } from "@jamclef/shared";
import type { ReportReason } from "@jamclef/shared";
import { reportJam } from "../api/jamApi";
import { CloseButton } from "./CloseButton";

const REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Spam or advertising" },
  { value: "offensive", label: "Offensive or hateful" },
  { value: "copyright", label: "Uses someone else's music without permission" },
  { value: "other", label: "Something else" },
];

type State = { phase: "editing" | "sending" | "sent" } | { phase: "error"; message: string };

export function ReportJam({
  jamId,
  open,
  onClose,
}: {
  jamId: string;
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<State>({ phase: "editing" });
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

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

  function clickBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="share-dialog"
      aria-labelledby="report-title"
      onClose={onClose}
      onClick={clickBackdrop}
    >
      <div className="share-panel">
        <div className="share-dialog-head">
          <h2 id="report-title" className="section-title">
            Report jam
          </h2>
          <CloseButton onClick={onClose} />
        </div>
        {state.phase === "sent" ? (
          <>
            <p className="player-status" role="status">
              Thanks. A moderator will take a look.
            </p>
            <div className="dialog-actions">
              <button type="button" className="play-button" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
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
            <div className="dialog-actions">
              <button type="button" className="toggle-button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="play-button" disabled={state.phase === "sending"}>
                {state.phase === "sending" ? "Sending…" : "Send report"}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
