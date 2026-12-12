// The owner's Share window on a saved jam, like a Google Doc's: the link, who
// can open it ("General access"), and the people added by email.
//
// It's the browser's own <dialog>, opened as a modal: it keeps keyboard focus
// inside while open, closes on Escape, and screen readers announce it.
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import type { FormEvent } from "react";
import type { JamAccess, JamMember, MemberRole } from "@jamclef/shared";
import { listMembers, shareJam, unshareJam, updateJam } from "../api/jamApi";
import { CloseButton } from "./CloseButton";

const ACCESS_CHOICES: { value: JamAccess; label: string; hint: string }[] = [
  {
    value: "private",
    label: "Restricted",
    hint: "Only you and the people added below can open it.",
  },
  {
    value: "link",
    label: "Anyone with the link",
    hint: "Anyone with the link can listen. Anyone signed in can send layers.",
  },
  {
    value: "public",
    label: "Public on Explore",
    hint: "Anyone can find it on Explore and send layers.",
  },
];

const ROLE_LABELS: Record<MemberRole, string> = {
  listener: "Can listen",
  contributor: "Can add layers",
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function SharePanel({
  jamId,
  title,
  shareUrl,
  initialAccess,
  open,
  onClose,
}: {
  jamId: string;
  title: string;
  shareUrl: string;
  initialAccess: JamAccess;
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [access, setAccess] = useState(initialAccess);
  const [members, setMembers] = useState<JamMember[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("contributor");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The people are loaded the first time the window opens.
  useEffect(() => {
    if (!open || members !== null) return;
    let cancelled = false;
    listMembers(jamId).then(
      (list) => !cancelled && setMembers(list.members),
      (err: unknown) => !cancelled && setProblem(`Couldn't load the people: ${errorText(err)}`),
    );
    return () => {
      cancelled = true;
    };
  }, [open, members, jamId]);

  /** A click on the dim backdrop (the dialog itself, outside its content) closes it. */
  function clickBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  /** Runs a change, showing its problem if it fails. */
  async function attempt(change: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await change();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function changeAccess(next: JamAccess) {
    void attempt(async () => {
      const jam = await updateJam(jamId, { access: next });
      setAccess(jam.access);
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    void attempt(async () => {
      setMembers((await shareJam(jamId, email, role)).members);
      setEmail("");
    });
  }

  function changeRole(member: JamMember, next: MemberRole) {
    void attempt(async () => setMembers((await shareJam(jamId, member.email, next)).members));
  }

  function remove(member: JamMember) {
    void attempt(async () => setMembers((await unshareJam(jamId, member.email)).members));
  }

  async function copyLink() {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
  }

  const chosen = ACCESS_CHOICES.find((choice) => choice.value === access);

  return (
    <dialog
      ref={dialogRef}
      className="share-dialog"
      aria-labelledby="share-title"
      onClose={onClose}
      onClick={clickBackdrop}
    >
      <div className="share-panel">
        <div className="share-dialog-head">
          <h2 id="share-title" className="section-title">{`Share "${title}"`}</h2>
          <CloseButton onClick={onClose} />
        </div>

        <label className="field">
          General access
          <select
            value={access}
            disabled={busy}
            onChange={(event) => changeAccess(event.target.value as JamAccess)}
          >
            {ACCESS_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          {chosen && <span className="share-hint">{chosen.hint}</span>}
        </label>

        <form className="share-add" onSubmit={add}>
          <label className="field">
            Add people
            <input
              type="email"
              placeholder="Email address"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field share-role">
            Role
            <select value={role} onChange={(event) => setRole(event.target.value as MemberRole)}>
              <option value="contributor">{ROLE_LABELS.contributor}</option>
              <option value="listener">{ROLE_LABELS.listener}</option>
            </select>
          </label>
          <button type="submit" className="toggle-button" disabled={busy || !email.trim()}>
            Add
          </button>
        </form>
        <p className="share-hint">
          Nobody gets an email. Send them the link; it works once they sign in with that address.
        </p>

        {members && members.length > 0 && (
          <ul className="member-list" aria-label="People with access">
            {members.map((member) => (
              <li key={member.email} className="member">
                <span className="member-email">{member.email}</span>
                <select
                  aria-label={`Role for ${member.email}`}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) => changeRole(member, event.target.value as MemberRole)}
                >
                  <option value="contributor">{ROLE_LABELS.contributor}</option>
                  <option value="listener">{ROLE_LABELS.listener}</option>
                </select>
                <button
                  type="button"
                  className="text-button is-danger"
                  disabled={busy}
                  onClick={() => remove(member)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {problem && (
          <p className="player-status notice is-error" role="alert">
            {problem}
          </p>
        )}

        <div className="dialog-actions is-split">
          <button type="button" className="toggle-button" onClick={() => void copyLink()}>
            <LinkIcon />
            {copied ? "Link copied" : "Copy link"}
          </button>
          <button type="button" className="play-button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** A chain link, like lucide's "link". */
function LinkIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  );
}
