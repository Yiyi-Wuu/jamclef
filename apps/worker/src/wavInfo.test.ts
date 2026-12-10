import { describe, expect, it } from "vitest";
import { makeWav } from "./test/wav";
import { InvalidWavError, readWavInfo, wavPeaks } from "./wavInfo";

const tone = (frames: number) => Float32Array.from({ length: frames }, (_, i) => Math.sin(i / 10));

describe("readWavInfo", () => {
  it("reads a mono file", () => {
    const info = readWavInfo(makeWav([tone(48000)], 48000));
    expect(info).toEqual({
      sampleRate: 48000,
      channels: 1,
      frames: 48000,
      durationSeconds: 1,
      dataOffset: 44,
      dataBytes: 96000,
    });
  });

  it("reads a stereo file", () => {
    const info = readWavInfo(makeWav([tone(22050), tone(22050)], 44100));
    expect(info).toMatchObject({ channels: 2, frames: 22050, durationSeconds: 0.5 });
  });

  it("skips other chunks before the samples, including their padding byte", () => {
    const info = readWavInfo(makeWav([tone(100)], 48000, { extraChunk: true }));
    expect(info).toMatchObject({ frames: 100, dataOffset: 44 + 14 });
  });

  it.each([
    ["random bytes", new Uint8Array(100).fill(7), /Not a WAV/],
    ["an empty file", new Uint8Array(0), /Not a WAV/],
    ["24-bit samples", makeWav([tone(10)], 48000, { bits: 24 }), /16-bit PCM/],
    ["floating-point samples", makeWav([tone(10)], 48000, { format: 3 }), /16-bit PCM/],
    ["a strange sample rate", makeWav([tone(10)], 1000), /sample rate/],
    ["no samples", makeWav([new Float32Array(0)], 48000), /no samples/],
  ])("refuses %s", (_name, bytes, message) => {
    expect(() => readWavInfo(bytes)).toThrow(InvalidWavError);
    expect(() => readWavInfo(bytes)).toThrow(message);
  });

  it("refuses a file that's cut short", () => {
    const whole = makeWav([tone(1000)], 48000);
    expect(() => readWavInfo(whole.subarray(0, 500))).toThrow(/cut short/);
  });
});

describe("wavPeaks", () => {
  it("finds the loudest sample in each slice", () => {
    // Quiet first half, loud second half.
    const samples = Float32Array.from({ length: 1000 }, (_, i) => (i < 500 ? 0.25 : -0.75));
    const bytes = makeWav([samples], 48000);
    expect(wavPeaks(bytes, readWavInfo(bytes), 4)).toEqual([0.25, 0.25, 0.75, 0.75]);
  });

  it("uses the louder channel", () => {
    const bytes = makeWav(
      [new Float32Array(100).fill(0.1), new Float32Array(100).fill(0.5)],
      48000,
    );
    expect(wavPeaks(bytes, readWavInfo(bytes), 2)).toEqual([0.5, 0.5]);
  });

  it("works with fewer samples than points", () => {
    const bytes = makeWav([Float32Array.of(0.5, 1)], 48000);
    expect(wavPeaks(bytes, readWavInfo(bytes), 4)).toHaveLength(4);
  });
});
