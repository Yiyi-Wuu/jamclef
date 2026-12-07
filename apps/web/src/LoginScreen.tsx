// The first screen for anyone signed out on the home page.
import { useState } from "react";
import { authClient } from "./api/authClient";

export function LoginScreen() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    // On success the browser leaves for Google, so `busy` only resets on failure.
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: window.location.href,
    });
    if (error) {
      setError(error.message ?? "Couldn't start signing in. Try again.");
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <section className="login-card" aria-labelledby="login-title">
        <h1 id="login-title" className="login-title">
          JamClef
        </h1>
        <p className="login-lead">
          Post a loop. Other musicians record layers on top in the browser, and you choose which
          ones join the mix.
        </p>
        <button
          type="button"
          className="play-button login-button"
          onClick={() => void signIn()}
          disabled={busy}
        >
          {busy ? "Opening Google…" : "Continue with Google"}
        </button>
        {error && (
          <p className="player-status notice is-error" role="alert">
            {error}
          </p>
        )}
        <p className="login-note">
          Opening a shared jam's link doesn't need an account. You can also{" "}
          <a href="/explore">explore public jams</a>.
        </p>
      </section>
    </main>
  );
}
