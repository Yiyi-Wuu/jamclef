// The owner's name on a jam's page, their follower count, and a Follow
// button for signed-in people who aren't the owner.
import { useEffect, useState } from "react";
import type { FollowStatus } from "@jamclef/shared";
import { getFollowStatus, setFollowing } from "../api/jamApi";

interface FollowButtonProps {
  userId: string;
  name: string;
  /** Signed in as someone other than this user. */
  canFollow: boolean;
}

function followers(count: number): string {
  return `${count} ${count === 1 ? "follower" : "followers"}`;
}

export function FollowButton({ userId, name, canFollow }: FollowButtonProps) {
  const [status, setStatus] = useState<FollowStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getFollowStatus(userId).then(
      (next) => !cancelled && setStatus(next),
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function toggle() {
    if (!status) return;
    const next = !status.following;
    setBusy(true);
    setError(null);
    try {
      await setFollowing(userId, next);
      setStatus({ following: next, followers: status.followers + (next ? 1 : -1) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="follow-row">
      <span className="loop-meta">
        {`by ${name}`}
        {status && ` · ${followers(status.followers)}`}
      </span>
      {canFollow && status && (
        <button
          type="button"
          className="toggle-button"
          aria-pressed={status.following}
          disabled={busy}
          onClick={() => void toggle()}
        >
          {status.following ? "Following" : "Follow"}
        </button>
      )}
      {error && (
        <span className="player-status notice is-error" role="status">
          {error}
        </span>
      )}
    </div>
  );
}
