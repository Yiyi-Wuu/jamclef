// Top-right corner: "Sign in with Google", or the signed-in person with Sign out.
import { authClient } from "../api/authClient";

interface AccountMenuProps {
  /** Asked before signing in or out, since both leave the current mix. */
  unsavedWork?: boolean;
}

const LEAVE_WARNING = "Your unsaved layers will be lost. Continue?";

export function AccountMenu({ unsavedWork = false }: AccountMenuProps) {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) return <div className="account-menu" aria-busy="true" />;

  if (!session) {
    const signIn = () => {
      if (
        unsavedWork &&
        !window.confirm("Signing in reloads the page. Unsaved layers will be lost.")
      ) {
        return;
      }
      void authClient.signIn.social({ provider: "google", callbackURL: window.location.href });
    };
    return (
      <div className="account-menu">
        <button type="button" className="toggle-button" onClick={signIn}>
          Sign in with Google
        </button>
      </div>
    );
  }

  const { user } = session;
  return (
    <div className="account-menu">
      {user.image && (
        // Google's photo links can refuse requests that say which site they came from.
        <img className="account-photo" src={user.image} alt="" referrerPolicy="no-referrer" />
      )}
      <span className="account-name">{user.name}</span>
      <button
        type="button"
        className="toggle-button"
        onClick={() => {
          if (unsavedWork && !window.confirm(LEAVE_WARNING)) return;
          void authClient.signOut();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
