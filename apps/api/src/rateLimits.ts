/**
 * Requests allowed per IP address per minute. A save needs one upload link
 * per track, so that limit stays above 1 + MAX_LAYERS_PER_JAM.
 */
export const RATE_LIMITS = {
  perMinute: 200,
  uploadLinksPerMinute: 40,
  savesPerMinute: 10,
  /** Follows and unfollows: enough for clicking around, not for following everyone by script. */
  followsPerMinute: 30,
  /** Adding, changing and removing people on a jam. */
  sharingPerMinute: 30,
};
