// Turns raw samples into a WAV file: a 44-byte header followed by the
// samples as 16-bit whole numbers. WAV needs no encoder library and every
// browser can decode it. The trade-off is size, about 10 MB a minute in stereo.

const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

/** Encodes one or more channels of equal length as 16-bit PCM WAV bytes. */
export function encodeWavBytes(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const channelCount = channels.length;
  const frames = channels[0]?.length ?? 0;
  const dataBytes = frames * channelCount * BYTES_PER_SAMPLE;
  const bytes = new ArrayBuffer(HEADER_BYTES + dataBytes);
  const view = new DataView(bytes);

  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // size of the format section
  view.setUint16(20, 1, true); // 1 = plain PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * BYTES_PER_SAMPLE, true); // bytes per second
  view.setUint16(32, channelCount * BYTES_PER_SAMPLE, true); // bytes per frame
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true); // bits per sample
  text(36, "data");
  view.setUint32(40, dataBytes, true);

  // Channels are interleaved: left, right, left, right, …
  let offset = HEADER_BYTES;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const sample = Math.max(-1, Math.min(1, channel[frame] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += BYTES_PER_SAMPLE;
    }
  }
  return bytes;
}

export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  return new Blob([encodeWavBytes(channels, sampleRate)], { type: "audio/wav" });
}

/** Every channel of an AudioBuffer, in order. */
export function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
}
