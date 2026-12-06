import { describe, expect, it } from "vitest";
import { encodeWavBytes } from "./wav";

function text(view: DataView, offset: number, length: number): string {
  return String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));
}

describe("encodeWavBytes", () => {
  it("writes a standard 16-bit PCM header", () => {
    const view = new DataView(encodeWavBytes([new Float32Array(10), new Float32Array(10)], 48000));

    expect(view.byteLength).toBe(44 + 10 * 2 * 2);
    expect(text(view, 0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8);
    expect(text(view, 8, 8)).toBe("WAVEfmt ");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(view, 36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(40);
  });

  it("interleaves channels and scales samples to 16-bit", () => {
    const left = new Float32Array([1, 0]);
    const right = new Float32Array([-1, 0.5]);
    const view = new DataView(encodeWavBytes([left, right], 44100));

    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(0);
    expect(view.getInt16(50, true)).toBe(Math.trunc(0.5 * 32767));
  });

  it("clips samples outside -1 to 1 instead of wrapping round", () => {
    const view = new DataView(encodeWavBytes([new Float32Array([2, -3])], 44100));
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
  });
});
