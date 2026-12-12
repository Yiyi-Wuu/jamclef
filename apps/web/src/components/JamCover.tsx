// A jam's cover picture next to its title. The owner of a saved jam clicks
// it: with no picture yet, that opens the file picker; with one, a small
// menu on the picture offers Change cover and Remove cover, like a playlist
// cover or a profile picture in most apps.
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { setCover, uploadCover } from "../api/jamApi";
import { makeCover } from "../cover/makeCover";

interface JamCoverProps {
  /** The saved jam's id, or null for a jam that isn't saved yet. */
  jamId: string | null;
  coverUrl: string | null;
  canEdit: boolean;
  /** Called with the new picture's link once a change is saved. */
  onCoverUrlChange: (coverUrl: string | null) => void;
}

export function JamCover({ jamId, coverUrl, canEdit, onCoverUrlChange }: JamCoverProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);

  // Clicking elsewhere, or pressing Escape, closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const clickAway = (event: PointerEvent) => {
      if (!coverRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", clickAway);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", clickAway);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);
  const editable = canEdit && jamId !== null;

  async function change(next: () => Promise<string | null>) {
    if (!jamId) return;
    setBusy(true);
    setError(null);
    try {
      const jam = await setCover(jamId, await next());
      onCoverUrlChange(jam.coverUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Clear the picker so choosing the same file again still triggers a change.
    event.target.value = "";
    if (file) void change(async () => uploadCover(await makeCover(file)));
  }

  if (!coverUrl && !editable) return null;

  const picture = coverUrl ? (
    <img className="jam-cover-image" src={coverUrl} alt="" />
  ) : (
    <span className="jam-cover-image is-empty" aria-hidden="true" />
  );

  if (!editable) return <div className="jam-cover">{picture}</div>;

  function choose() {
    setMenuOpen(false);
    pickerRef.current?.click();
  }

  return (
    <div className="jam-cover" ref={coverRef}>
      <input
        ref={pickerRef}
        type="file"
        accept="image/*"
        hidden
        onChange={pickFile}
        aria-label="Cover picture"
      />
      <button
        type="button"
        className="jam-cover-button"
        disabled={busy}
        aria-label={coverUrl ? "Cover options" : "Add cover"}
        {...(coverUrl ? { "aria-expanded": menuOpen } : {})}
        onClick={() => (coverUrl ? setMenuOpen(!menuOpen) : choose())}
      >
        {picture}
        <span className="jam-cover-overlay" aria-hidden="true">
          {busy ? "Saving…" : coverUrl ? "Edit cover" : "Add cover"}
        </span>
      </button>
      {menuOpen && (
        <div className="account-dropdown jam-cover-menu" role="menu">
          <button type="button" role="menuitem" className="account-dropdown-item" onClick={choose}>
            Change cover
          </button>
          <button
            type="button"
            role="menuitem"
            className="account-dropdown-item is-danger"
            onClick={() => {
              setMenuOpen(false);
              void change(async () => null);
            }}
          >
            Remove cover
          </button>
        </div>
      )}
      {error && (
        <p className="player-status notice is-error" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
