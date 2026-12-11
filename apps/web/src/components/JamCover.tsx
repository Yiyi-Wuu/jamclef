// A jam's cover picture next to its title. The owner of a saved jam can add,
// change or remove it.
import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { setCover, uploadCover } from "../api/jamApi";
import { makeCover } from "../cover/makeCover";

interface JamCoverProps {
  /** The saved jam's id, or null for a jam that isn't saved yet. */
  jamId: string | null;
  coverUrl: string | null;
  canEdit: boolean;
}

export function JamCover({ jamId, coverUrl: savedUrl, canEdit }: JamCoverProps) {
  const [coverUrl, setCoverUrl] = useState(savedUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const editable = canEdit && jamId !== null;

  async function change(next: () => Promise<string | null>) {
    if (!jamId) return;
    setBusy(true);
    setError(null);
    try {
      const jam = await setCover(jamId, await next());
      setCoverUrl(jam.coverUrl);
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

  return (
    <div className="jam-cover">
      {coverUrl ? (
        <img className="jam-cover-image" src={coverUrl} alt="" />
      ) : (
        <div className="jam-cover-image is-empty" aria-hidden="true" />
      )}
      {editable && (
        <div className="jam-cover-controls">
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
            className="toggle-button"
            disabled={busy}
            onClick={() => pickerRef.current?.click()}
          >
            {busy ? "Saving…" : coverUrl ? "Change cover" : "Add cover"}
          </button>
          {coverUrl && (
            <button
              type="button"
              className="toggle-button"
              disabled={busy}
              onClick={() => void change(async () => null)}
            >
              Remove
            </button>
          )}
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
