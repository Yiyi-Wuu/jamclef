// Top right: "Sign in with Google", or the signed-in person's photo and name.
// Clicking them opens a small menu with Settings and Sign out.
import { useEffect, useRef, useState } from "react";
import { authClient } from "../api/authClient";
import { getMe } from "../api/jamApi";

interface AccountMenuProps {
  /** Asked before signing in or out, since both leave the current mix. */
  unsavedWork?: boolean;
}

const LEAVE_WARNING = "Your unsaved layers will be lost. Continue?";

/** Sent on window when the profile picture changes, so the menu shows the new one. */
export const PHOTO_CHANGED = "jamclef:photo-changed";

/** Signs out after checking about unsaved work. */
export function signOut(unsavedWork: boolean) {
  if (unsavedWork && !window.confirm(LEAVE_WARNING)) return;
  void authClient.signOut();
}

export function AccountMenu({ unsavedWork = false }: AccountMenuProps) {
  const { data: session, isPending } = authClient.useSession();
  const [open, setOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  // Undefined until the server answers, so Google's photo doesn't flash first.
  const [photoUrl, setPhotoUrl] = useState<string | null | undefined>(undefined);
  const menuRef = useRef<HTMLDivElement>(null);
  const userId = session?.user.id;

  // Moderators get a Moderation link. Only the server knows who they are.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    getMe().then(
      (me) => {
        if (cancelled) return;
        setIsAdmin(me.isAdmin);
        setPhotoUrl(me.photoUrl);
      },
      () => {},
    );
    const photoChanged = (event: Event) =>
      setPhotoUrl((event as CustomEvent<string | null>).detail);
    window.addEventListener(PHOTO_CHANGED, photoChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(PHOTO_CHANGED, photoChanged);
    };
  }, [userId]);

  // Clicking anywhere else, or pressing Escape, closes the menu.
  useEffect(() => {
    if (!open) return;
    const clickAway = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", clickAway);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", clickAway);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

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
    <div className="account-menu" ref={menuRef}>
      <button
        type="button"
        className="account-button"
        aria-expanded={open}
        aria-controls="account-dropdown"
        onClick={() => setOpen(!open)}
      >
        {photoUrl ? (
          // Google's photo links can refuse requests that say which site they came from.
          <img className="account-photo" src={photoUrl} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="account-photo is-empty" aria-hidden="true" />
        )}
        <span className="account-name">{user.name}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id="account-dropdown" className="account-dropdown">
          <a className="account-dropdown-item" href="/settings">
            Settings
          </a>
          {isAdmin && (
            <a className="account-dropdown-item" href="/admin">
              Moderation
            </a>
          )}
          <button
            type="button"
            className="account-dropdown-item"
            onClick={() => {
              setOpen(false);
              signOut(unsavedWork);
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
