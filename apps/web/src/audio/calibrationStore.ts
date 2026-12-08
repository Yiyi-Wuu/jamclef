// Saved latency calibrations, one per microphone, in the browser's localStorage.
//
// Latency depends on the hardware: a USB interface, laptop speakers and
// Bluetooth headphones can differ by 200 ms or more. So each microphone gets
// its own saved value instead of one setting for everything.
import { z } from "zod";

const KEY_PREFIX = "jamclef.latency.";

const savedLatencySchema = z.object({
  latencySeconds: z.number().min(-0.5).max(1),
  /** "measured" by the chirp test, or set by hand with the slider. */
  method: z.enum(["measured", "manual"]),
  savedAt: z.string(),
});

export type SavedLatency = z.infer<typeof savedLatencySchema>;

/** The parts of localStorage this uses, so tests can pass a plain object. */
export type LatencyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function keyFor(deviceId: string): string {
  return KEY_PREFIX + (deviceId || "default");
}

/** The saved calibration for a microphone, or null if there isn't a valid one. */
export function loadLatency(storage: LatencyStorage, deviceId: string): SavedLatency | null {
  const raw = storage.getItem(keyFor(deviceId));
  if (raw === null) return null;
  try {
    const parsed = savedLatencySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveLatency(
  storage: LatencyStorage,
  deviceId: string,
  latencySeconds: number,
  method: SavedLatency["method"],
  now = new Date(),
): SavedLatency {
  const saved = savedLatencySchema.parse({ latencySeconds, method, savedAt: now.toISOString() });
  storage.setItem(keyFor(deviceId), JSON.stringify(saved));
  return saved;
}

export function clearLatency(storage: LatencyStorage, deviceId: string): void {
  storage.removeItem(keyFor(deviceId));
}
