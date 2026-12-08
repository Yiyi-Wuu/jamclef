// The signed-in user's settings: their display name, recording latency, and signing out.
import { useState } from "react";
import type { FormEvent } from "react";
import { MAX_DISPLAY_NAME_LENGTH, updateProfileSchema } from "@jamclef/shared";
import { authClient } from "./api/authClient";
import { signOut } from "./components/AccountMenu";
import { TopBar } from "./components/TopBar";

type SaveState = { phase: "idle" | "saving" | "saved" } | { phase: "error"; message: string };

export function SettingsPage() {
  const { data: session } = authClient.useSession();
  const [name, setName] = useState(session?.user.name ?? "");
  const [save, setSave] = useState<SaveState>({ phase: "idle" });

  if (!session) return null;
  const { user } = session;

  async function saveName(event: FormEvent) {
    event.preventDefault();
    const check = updateProfileSchema.safeParse({ name: name.trim() });
    if (!check.success) {
      setSave({ phase: "error", message: check.error.issues[0]?.message ?? "Check the name" });
      return;
    }
    setSave({ phase: "saving" });
    const { error } = await authClient.updateUser(check.data);
    if (error) {
      setSave({ phase: "error", message: error.message ?? "Couldn't save. Try again." });
      return;
    }
    setName(check.data.name);
    setSave({ phase: "saved" });
  }

  return (
    <main className="page">
      <TopBar />
      <h1 className="page-title">Settings</h1>

      <section className="player" aria-labelledby="profile-title">
        <h2 id="profile-title" className="section-title">
          Profile
        </h2>
        <div className="profile-summary">
          {user.image && (
            <img className="profile-photo" src={user.image} alt="" referrerPolicy="no-referrer" />
          )}
          <p className="player-status">Signed in with Google as {user.email}</p>
        </div>
        <form className="settings-form" onSubmit={(event) => void saveName(event)}>
          <label className="field">
            Display name
            <input
              value={name}
              maxLength={MAX_DISPLAY_NAME_LENGTH}
              onChange={(event) => {
                setName(event.target.value);
                setSave({ phase: "idle" });
              }}
            />
          </label>
          <p className="player-status">Shown next to your jams and the layers you add.</p>
          <div className="player-controls">
            <button
              type="submit"
              className="play-button"
              disabled={save.phase === "saving" || name.trim() === user.name}
            >
              {save.phase === "saving" ? "Saving…" : "Save"}
            </button>
            {save.phase === "saved" && (
              <span className="player-status notice is-success" role="status">
                Saved.
              </span>
            )}
            {save.phase === "error" && (
              <span className="player-status notice is-error" role="status">
                {save.message}
              </span>
            )}
          </div>
        </form>
      </section>

      <section className="player" aria-labelledby="latency-title">
        <h2 id="latency-title" className="section-title">
          Recording latency
        </h2>
        <p className="player-status">
          If your recorded layers sound a little late or early, measure the delay on this device.
        </p>
        <div className="player-controls">
          <a className="toggle-button" href="/calibrate">
            Measure latency
          </a>
        </div>
      </section>

      <section className="player" aria-labelledby="account-title">
        <h2 id="account-title" className="section-title">
          Account
        </h2>
        <div className="player-controls">
          <button type="button" className="toggle-button" onClick={() => signOut(false)}>
            Sign out
          </button>
        </div>
      </section>
    </main>
  );
}
