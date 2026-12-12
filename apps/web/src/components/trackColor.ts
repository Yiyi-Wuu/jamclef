// Which of palette.css's track colors a track or jam uses.

/** How many layer colors palette.css defines, after the loop's own. */
export const LAYER_COLORS = 6;

/**
 * The CSS color for the track at `index` in a mix: the loop gets the accent,
 * and layers take turns through the track colors.
 */
export function trackColor(index: number): string {
  const slot = index === 0 ? 0 : 1 + ((index - 1) % LAYER_COLORS);
  return `var(--track-${slot})`;
}

/** A color for a jam's card, picked from its id so it never changes. */
export function jamColor(jamId: string): string {
  let hash = 0;
  for (const char of jamId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `var(--track-${hash % (LAYER_COLORS + 1)})`;
}
