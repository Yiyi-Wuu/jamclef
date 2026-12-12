// Undo and redo for changes to the mix, like ⌘Z in any editor.
//
// Before each change the page calls remember() with how the mix is now.
// undo() hands back the last remembered state to restore, and keeps the
// current one for redo(). A new change clears the redo list, as usual.
//
// Small steps of one gesture, such as dragging a volume slider, share a
// `mergeKey`: steps with the same key less than MERGE_MS apart count as one,
// so a single undo puts back where the drag started.

/** Steps with the same mergeKey closer together than this undo as one. */
export const MERGE_MS = 1000;
/** Oldest steps are forgotten past this many. */
export const MAX_STEPS = 100;

interface Step<T> {
  state: T;
  /** What the change was, such as "Delete Take 2", for messages. */
  label: string;
  mergeKey: string | null;
  at: number;
}

export class MixHistory<T> {
  private past: Step<T>[] = [];
  private future: Step<T>[] = [];

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Call just before a change, with the state before it. */
  remember(before: T, label: string, mergeKey: string | null = null, now = Date.now()): void {
    const last = this.past.at(-1);
    if (mergeKey !== null && last?.mergeKey === mergeKey && now - last.at < MERGE_MS) {
      last.at = now;
      return;
    }
    this.past.push({ state: before, label, mergeKey, at: now });
    if (this.past.length > MAX_STEPS) this.past.shift();
    this.future = [];
  }

  /** The state to go back to, given the current one, or null if there's nothing to undo. */
  undo(current: T): { state: T; label: string } | null {
    const step = this.past.pop();
    if (!step) return null;
    this.future.push({ ...step, state: current });
    return { state: step.state, label: step.label };
  }

  /** The state to go forward to, given the current one, or null if there's nothing to redo. */
  redo(current: T): { state: T; label: string } | null {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push({ ...step, state: current, mergeKey: null });
    return { state: step.state, label: step.label };
  }
}
