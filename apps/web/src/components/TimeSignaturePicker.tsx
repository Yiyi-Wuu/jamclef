// Picks a time signature: the common ones from a list, or any other with
// "Other…", which shows a number for the top and a choice for the bottom.
import { useState } from "react";
import { BEAT_UNITS, MAX_BEATS_PER_BAR } from "@jamclef/shared";
import type { BeatUnit } from "@jamclef/shared";

export interface Signature {
  beatsPerBar: number;
  beatUnit: BeatUnit;
}

/** The signatures most music uses, most common first. */
export const COMMON_SIGNATURES: Signature[] = [
  { beatsPerBar: 4, beatUnit: 4 },
  { beatsPerBar: 3, beatUnit: 4 },
  { beatsPerBar: 2, beatUnit: 4 },
  { beatsPerBar: 5, beatUnit: 4 },
  { beatsPerBar: 6, beatUnit: 8 },
  { beatsPerBar: 7, beatUnit: 8 },
  { beatsPerBar: 9, beatUnit: 8 },
  { beatsPerBar: 12, beatUnit: 8 },
];

const OTHER = "other";

function keyOf({ beatsPerBar, beatUnit }: Signature): string {
  return `${beatsPerBar}/${beatUnit}`;
}

export function isCommon(signature: Signature): boolean {
  return COMMON_SIGNATURES.some((common) => keyOf(common) === keyOf(signature));
}

export function TimeSignaturePicker({
  value,
  onChange,
}: {
  value: Signature;
  onChange: (next: Signature) => void;
}) {
  const [custom, setCustom] = useState(() => !isCommon(value));

  function choose(key: string) {
    if (key === OTHER) {
      setCustom(true);
      return;
    }
    const picked = COMMON_SIGNATURES.find((common) => keyOf(common) === key);
    if (picked) {
      setCustom(false);
      onChange(picked);
    }
  }

  return (
    <div className="time-signature">
      <label className="field">
        Time signature
        <select
          value={custom ? OTHER : keyOf(value)}
          onChange={(event) => choose(event.target.value)}
        >
          {COMMON_SIGNATURES.map((common) => (
            <option key={keyOf(common)} value={keyOf(common)}>
              {keyOf(common)}
            </option>
          ))}
          <option value={OTHER}>Other…</option>
        </select>
      </label>
      {custom && (
        <div className="time-signature-custom">
          <label className="field">
            Beats per bar
            <input
              type="number"
              min={1}
              max={MAX_BEATS_PER_BAR}
              value={value.beatsPerBar}
              onChange={(event) => onChange({ ...value, beatsPerBar: Number(event.target.value) })}
            />
          </label>
          <span className="time-signature-slash" aria-hidden="true">
            /
          </span>
          <label className="field">
            Beat note
            <select
              value={value.beatUnit}
              onChange={(event) =>
                onChange({ ...value, beatUnit: Number(event.target.value) as BeatUnit })
              }
            >
              {BEAT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
