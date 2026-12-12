// The signed-in user's picture in Settings, with buttons to change it or go
// back to their Google photo. The picture is cropped to a square in the
// browser and uploaded like a jam cover.
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { Me } from "@jamclef/shared";
import { getMe, setAvatar, uploadCover } from "../api/jamApi";
import { makeCover } from "../cover/makeCover";
import { PHOTO_CHANGED } from "./AccountMenu";

export function ProfilePhoto() {
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    getMe().then(
      (answer) => !cancelled && setMe(answer),
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function change(next: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    try {
      const answer = await setAvatar(await next());
      setMe(answer);
      window.dispatchEvent(new CustomEvent(PHOTO_CHANGED, { detail: answer.photoUrl }));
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

  return (
    <div className="profile-photo-editor">
      {me?.photoUrl ? (
        <img className="profile-photo" src={me.photoUrl} alt="" referrerPolicy="no-referrer" />
      ) : (
        <span className="profile-photo is-empty" aria-hidden="true" />
      )}
      <div className="jam-cover-controls">
        <input
          ref={pickerRef}
          type="file"
          accept="image/*"
          hidden
          onChange={pickFile}
          aria-label="Profile picture"
        />
        <button
          type="button"
          className="toggle-button"
          disabled={busy || !me}
          onClick={() => pickerRef.current?.click()}
        >
          {busy ? "Saving…" : "Change picture"}
        </button>
        {me?.hasUploadedPhoto && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void change(async () => null)}
          >
            Use Google photo
          </button>
        )}
      </div>
      {error && (
        <p className="player-status notice is-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
