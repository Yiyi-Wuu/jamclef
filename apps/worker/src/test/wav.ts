// Builds WAV files for tests, the same way the website does.

/** A 16-bit PCM WAV of `channels`, with any `extraChunks` placed before the samples. */
export function makeWav(
  channels: Float32Array[],
  sampleRate: number,
  options: { bits?: number; format?: number; extraChunk?: boolean } = {},
): Uint8Array {
  const bits = options.bits ?? 16;
  const bytesPerSample = bits / 8;
  const frames = channels[0]?.length ?? 0;
  const dataBytes = frames * channels.length * bytesPerSample;
  const extra = options.extraChunk ? 8 + 5 + 1 : 0; // a 5-byte chunk, padded to 6
  const bytes = new Uint8Array(44 + extra + dataBytes);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, options.format ?? 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels.length * bytesPerSample, true);
  view.setUint16(32, channels.length * bytesPerSample, true);
  view.setUint16(34, bits, true);
  let offset = 36;
  if (options.extraChunk) {
    text(offset, "LIST");
    view.setUint32(offset + 4, 5, true);
    offset += extra;
  }
  text(offset, "data");
  view.setUint32(offset + 4, dataBytes, true);
  offset += 8;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const sample = Math.max(-1, Math.min(1, channel[frame] ?? 0));
      if (bits === 16) view.setInt16(offset, Math.round(sample * 0x7fff), true);
      offset += bytesPerSample;
    }
  }
  return bytes;
}

/** `seconds` of a sine tone plus a little noise, so the encoder has real work to do. */
export function testTone(seconds: number, sampleRate: number, hz = 440): Float32Array {
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  return Float32Array.from(
    { length: Math.round(seconds * sampleRate) },
    (_, i) => Math.sin((2 * Math.PI * hz * i) / sampleRate) * 0.5 + noise() * 0.05,
  );
}
