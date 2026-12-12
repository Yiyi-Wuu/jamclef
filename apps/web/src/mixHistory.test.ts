import { describe, expect, it } from "vitest";
import { MAX_STEPS, MERGE_MS, MixHistory } from "./mixHistory";

describe("MixHistory", () => {
  it("undoes back through changes and redoes forward again", () => {
    const history = new MixHistory<number>();
    history.remember(1, "first");
    history.remember(2, "second");

    expect(history.undo(3)).toEqual({ state: 2, label: "second" });
    expect(history.undo(2)).toEqual({ state: 1, label: "first" });
    expect(history.undo(1)).toBeNull();
    expect(history.redo(1)).toEqual({ state: 2, label: "first" });
    expect(history.redo(2)).toEqual({ state: 3, label: "second" });
    expect(history.redo(3)).toBeNull();
  });

  it("forgets the redo steps once something new changes", () => {
    const history = new MixHistory<number>();
    history.remember(1, "first");
    history.undo(2);
    history.remember(1, "other");
    expect(history.canRedo).toBe(false);
  });

  it("merges quick steps of one gesture, so one undo goes back to its start", () => {
    const history = new MixHistory<number>();
    history.remember(10, "volume", "volume:a", 0);
    history.remember(11, "volume", "volume:a", 200);
    history.remember(12, "volume", "volume:a", 400);

    expect(history.undo(13)).toEqual({ state: 10, label: "volume" });
    expect(history.canUndo).toBe(false);
  });

  it("keeps steps apart after a pause or on another track", () => {
    const history = new MixHistory<number>();
    history.remember(10, "volume", "volume:a", 0);
    history.remember(11, "volume", "volume:a", MERGE_MS + 1);
    history.remember(12, "volume", "volume:b", MERGE_MS + 2);

    expect(history.undo(13)?.state).toBe(12);
    expect(history.undo(12)?.state).toBe(11);
    expect(history.undo(11)?.state).toBe(10);
  });

  it("forgets the oldest steps past the limit", () => {
    const history = new MixHistory<number>();
    for (let i = 0; i <= MAX_STEPS; i++) history.remember(i, "step");
    let undone = 0;
    while (history.undo(0)) undone++;
    expect(undone).toBe(MAX_STEPS);
  });
});
