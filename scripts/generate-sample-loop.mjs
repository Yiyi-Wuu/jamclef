// Generates the sample drum loop used by the loop player:
//   apps/web/public/loops/sample-120bpm-4bars.wav
//
// 120 BPM, 4/4 time, 4 bars = exactly 8.000 seconds.
// Kick on beats 1 and 3, snare on 2 and 4, hi-hat on every eighth note,
// plus a short high "ping" at the very start of the loop so you can hear
// where the loop restarts (useful when listening for gaps).
//
// Run:  node scripts/generate-sample-loop.mjs
//
// Why generate it instead of downloading one? No copyright questions, and
// the length is exact to the sample, which a seamless loop needs.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SAMPLE_RATE = 48000;
const BPM = 120;
const BEATS_PER_BAR = 4;
const BARS = 4;

const secondsPerBeat = 60 / BPM;
const totalBeats = BEATS_PER_BAR * BARS;
const length = Math.round(totalBeats * secondsPerBeat * SAMPLE_RATE); // 384000 samples
const out = new Float32Array(length);

// Seeded random numbers, so the file comes out identical every time.
let seed = 12345;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Adds a sound starting at `startSec`. Samples past the end wrap around to the
// start, so sound tails continue smoothly across the loop point.
function addSound(startSec, durationSec, sampleAt) {
  const start = Math.round(startSec * SAMPLE_RATE);
  const count = Math.round(durationSec * SAMPLE_RATE);
  for (let i = 0; i < count; i++) {
    const t = i / SAMPLE_RATE;
    out[(start + i) % length] += sampleAt(t);
  }
}

function kick(at) {
  let phase = 0;
  addSound(at, 0.4, (t) => {
    const freq = 45 + 75 * Math.exp(-t * 30); // pitch drops from 120 Hz to 45 Hz
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    return Math.sin(phase) * Math.exp(-t * 9) * 0.9;
  });
}

function snare(at) {
  addSound(at, 0.25, (t) => {
    const tone = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 25) * 0.35;
    const noise = (random() * 2 - 1) * Math.exp(-t * 18) * 0.45;
    return tone + noise;
  });
}

function hihat(at, loud) {
  let previous = 0;
  addSound(at, 0.06, (t) => {
    const noise = random() * 2 - 1;
    const bright = noise - previous; // simple high-pass: keeps the hiss, drops the rumble
    previous = noise;
    return bright * Math.exp(-t * 70) * (loud ? 0.22 : 0.13);
  });
}

function ping(at) {
  addSound(at, 0.12, (t) => Math.sin(2 * Math.PI * 1760 * t) * Math.exp(-t * 35) * 0.25);
}

for (let beat = 0; beat < totalBeats; beat++) {
  const at = beat * secondsPerBeat;
  const beatInBar = beat % BEATS_PER_BAR; // 0..3
  if (beatInBar === 0 || beatInBar === 2) kick(at);
  if (beatInBar === 1 || beatInBar === 3) snare(at);
  hihat(at, true);
  hihat(at + secondsPerBeat / 2, false);
}
ping(0);

// Scale so the loudest point is at 80% of full volume.
let peak = 0;
for (const s of out) peak = Math.max(peak, Math.abs(s));
const gain = 0.8 / peak;

// Write a 16-bit mono WAV file.
const dataBytes = length * 2;
const wav = Buffer.alloc(44 + dataBytes);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + dataBytes, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16); // fmt chunk size
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(1, 22); // mono
wav.writeUInt32LE(SAMPLE_RATE, 24);
wav.writeUInt32LE(SAMPLE_RATE * 2, 28); // bytes per second
wav.writeUInt16LE(2, 32); // bytes per sample frame
wav.writeUInt16LE(16, 34); // bits per sample
wav.write("data", 36);
wav.writeUInt32LE(dataBytes, 40);
for (let i = 0; i < length; i++) {
  const s = Math.max(-1, Math.min(1, out[i] * gain));
  wav.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
}

const here = dirname(fileURLToPath(import.meta.url));
const file = resolve(here, "../apps/web/public/loops/sample-120bpm-4bars.wav");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, wav);
console.log(`Wrote ${file} (${length} samples, ${(length / SAMPLE_RATE).toFixed(3)} s)`);
