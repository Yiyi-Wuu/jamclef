import { describe, expect, it } from "vitest";
import { makeWav } from "./test/wav";
import { InvalidWavError, readWavInfo } from "./wavInfo";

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
