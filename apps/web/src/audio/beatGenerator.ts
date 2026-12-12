// Makes a random drum loop from scratch: kick, snare and hi-hat sounds built
// from sine waves and noise, placed on a pattern that's picked at random.
// The same seed always gives the same beat, so "Shuffle" just picks a new seed.
//
// Generating the beat instead of using recorded drums means no copyright
// questions, no files to download, and a length that matches the loop to the
// exact sample.
import { beatSeconds } from "@jamclef/shared";
import { loopFramesFor } from "./newLoop";
import type { LoopTiming } from "./timing";

/** Steps per beat in the pattern grid: sixteenth notes. */
const STEPS_PER_BEAT = 4;

/** Seeded random numbers from 0 to 1 (the "mulberry32" method). */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which sixteenth-note steps of one bar each drum plays on. */
export interface BeatPattern {
  kick: boolean[];
  snare: boolean[];
  /** Quiet extra snare hits between the main ones. */
  ghost: boolean[];
  hat: boolean[];
}

/**
 * Picks a one-bar pattern. The kick always starts the bar and the snare
 * lands on every second beat, so it always feels like a beat; the rest is random.
 */
export function randomPattern(beatsPerBar: number, random: () => number): BeatPattern {
  const steps = beatsPerBar * STEPS_PER_BEAT;
  const snare = Array.from({ length: steps }, (_, step) => {
    const beat = step / STEPS_PER_BEAT;
    return Number.isInteger(beat) && beat % 2 === 1;
  });
  const kick = Array.from({ length: steps }, (_, step) => {
    if (step === 0) return true;
    if (snare[step]) return false;
    const chance = step % STEPS_PER_BEAT === 0 ? 0.4 : step % 2 === 0 ? 0.25 : 0.08;
    return random() < chance;
  });
  const ghost = Array.from(
    { length: steps },
    (_, step) => !snare[step] && !kick[step] && step % 2 === 1 && random() < 0.1,
  );
  // Hi-hats on every quarter, eighth or sixteenth note.
  const hatEvery = [4, 2, 2, 1][Math.floor(random() * 4)] ?? 2;
  const hat = Array.from({ length: steps }, (_, step) => step % hatEvery === 0);
  return { kick, snare, ghost, hat };
}

/**
 * One loop of a random beat, mono, `timing` long at `sampleRate`.
 * Sound tails that run past the end wrap round to the start, so the loop
 * repeats without a gap.
 */
export function generateBeat(timing: LoopTiming, sampleRate: number, seed: number): Float32Array {
  const random = seededRandom(seed);
  const beatLength = beatSeconds(timing);
  const stepSeconds = beatLength / STEPS_PER_BEAT;
  const length = loopFramesFor(timing, sampleRate);
  const out = new Float32Array(length);

  function addSound(startSec: number, durationSec: number, sampleAt: (t: number) => number) {
    const start = Math.round(startSec * sampleRate);
    const count = Math.round(durationSec * sampleRate);
    for (let i = 0; i < count; i++) {
      const at = (start + i) % length;
      out[at] = (out[at] ?? 0) + sampleAt(i / sampleRate);
    }
  }

  function kick(at: number) {
    let phase = 0;
    addSound(at, 0.4, (t) => {
      const freq = 45 + 75 * Math.exp(-t * 30); // pitch drops from 120 Hz to 45 Hz
      phase += (2 * Math.PI * freq) / sampleRate;
      return Math.sin(phase) * Math.exp(-t * 9) * 0.9;
    });
  }

  function snare(at: number, volume: number) {
    addSound(at, 0.25, (t) => {
      const tone = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 25) * 0.35;
      const noise = (random() * 2 - 1) * Math.exp(-t * 18) * 0.45;
      return (tone + noise) * volume;
    });
  }

  function hihat(at: number, loud: boolean) {
    let previous = 0;
    addSound(at, 0.06, (t) => {
      const noise = random() * 2 - 1;
      const bright = noise - previous; // simple high-pass: keeps the hiss, drops the rumble
      previous = noise;
      return bright * Math.exp(-t * 70) * (loud ? 0.22 : 0.13);
    });
  }

  const pattern = randomPattern(timing.beatsPerBar, random);
  // The last bar gets its own pattern, like a small fill before the loop repeats.
  const lastBar = timing.bars > 1 ? randomPattern(timing.beatsPerBar, random) : pattern;
  const steps = timing.beatsPerBar * STEPS_PER_BEAT;

  for (let bar = 0; bar < timing.bars; bar++) {
    const { kick: kicks, snare: snares, ghost, hat } = bar === timing.bars - 1 ? lastBar : pattern;
    for (let step = 0; step < steps; step++) {
      const at = (bar * steps + step) * stepSeconds;
      if (kicks[step]) kick(at);
      if (snares[step]) snare(at, 1);
      if (ghost[step]) snare(at, 0.3);
      if (hat[step]) hihat(at, step % STEPS_PER_BEAT === 0);
    }
  }

  // Scale so the loudest point is at 80% of full volume.
  let peak = 0;
  for (const sample of out) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0) {
    const gain = 0.8 / peak;
    for (let i = 0; i < length; i++) out[i] = (out[i] ?? 0) * gain;
  }
  return out;
}
