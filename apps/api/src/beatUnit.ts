// The database stores a time signature's bottom number as a plain integer.
import { BEAT_UNITS } from "@jamclef/shared";
import type { BeatUnit } from "@jamclef/shared";

/** The stored number as a BeatUnit. Only valid ones are ever saved; anything else reads as 4. */
export function toBeatUnit(stored: number): BeatUnit {
  return BEAT_UNITS.find((unit) => unit === stored) ?? 4;
}
