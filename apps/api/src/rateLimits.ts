/**
 * Requests allowed per IP address per minute. A save needs one upload link
 * per track, so that limit stays above 1 + MAX_LAYERS_PER_JAM.
 */
export const RATE_LIMITS = {
  perMinute: 200,
  uploadLinksPerMinute: 40,
  savesPerMinute: 10,
};
