// The home page: the login screen when signed out, the jam editor when signed in.
import { authClient } from "./api/authClient";
import { App } from "./App";
import { LoginScreen } from "./LoginScreen";
import { SAMPLE_LOOP } from "./loops";

export function Home() {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return (
      <main className="login">
        <p className="player-status" role="status">
          Loading…
        </p>
      </main>
    );
  }
  return session ? <App loop={SAMPLE_LOOP} /> : <LoginScreen />;
}
