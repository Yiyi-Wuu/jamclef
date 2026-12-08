import { describe, expect, it } from "vitest";
import { clearLatency, loadLatency, saveLatency, type LatencyStorage } from "./calibrationStore";

function memoryStorage(): LatencyStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

const NOW = new Date("2026-12-07T12:00:00Z");

describe("calibration store", () => {
  it("saves and loads a latency for a microphone", () => {
    const storage = memoryStorage();
    saveLatency(storage, "mic-1", 0.042, "measured", NOW);
    expect(loadLatency(storage, "mic-1")).toEqual({
      latencySeconds: 0.042,
      method: "measured",
      savedAt: NOW.toISOString(),
    });
  });

  it("keeps each microphone separate", () => {
    const storage = memoryStorage();
    saveLatency(storage, "mic-1", 0.04, "measured", NOW);
    saveLatency(storage, "mic-2", 0.2, "manual", NOW);
    expect(loadLatency(storage, "mic-1")?.latencySeconds).toBe(0.04);
    expect(loadLatency(storage, "mic-2")?.latencySeconds).toBe(0.2);
  });

  it("uses one shared slot when the browser gives no device id", () => {
    const storage = memoryStorage();
    saveLatency(storage, "", 0.05, "manual", NOW);
    expect(storage.items.has("jamclef.latency.default")).toBe(true);
    expect(loadLatency(storage, "")?.latencySeconds).toBe(0.05);
  });

  it("returns null when nothing is saved", () => {
    expect(loadLatency(memoryStorage(), "mic-1")).toBeNull();
  });

  it("ignores damaged or out-of-range values", () => {
    const storage = memoryStorage();
    storage.setItem("jamclef.latency.a", "not json");
    storage.setItem("jamclef.latency.b", JSON.stringify({ latencySeconds: 5, method: "manual" }));
    expect(loadLatency(storage, "a")).toBeNull();
    expect(loadLatency(storage, "b")).toBeNull();
  });

  it("refuses to save an impossible latency", () => {
    expect(() => saveLatency(memoryStorage(), "mic-1", 3, "manual", NOW)).toThrow();
  });

  it("clears a saved latency", () => {
    const storage = memoryStorage();
    saveLatency(storage, "mic-1", 0.04, "measured", NOW);
    clearLatency(storage, "mic-1");
    expect(loadLatency(storage, "mic-1")).toBeNull();
  });
});
