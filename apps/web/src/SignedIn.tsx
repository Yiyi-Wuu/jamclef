// Shows its page only to signed-in users; everyone else gets the login screen.
import type { ReactNode } from "react";
import { authClient } from "./api/authClient";
import { LoginScreen } from "./LoginScreen";

export function SignedIn({ children }: { children: ReactNode }) {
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
  return session ? children : <LoginScreen />;
}
