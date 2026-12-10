// Reads and checks the header of an uploaded WAV file.
//
// Anyone signed in can upload a file, so the worker doesn't trust that it's
// really audio. The website always uploads 16-bit PCM WAV (apps/web/src/audio/wav.ts),
// so anything else is refused before FFmpeg ever sees it.

export interface WavInfo {
  sampleRate: number;
  channels: number;
  /** Samples per channel. */
  frames: number;
  durationSeconds: number;
  /** Where the samples start in the file, in bytes. */
  dataOffset: number;
  /** How many bytes of samples there are. */
  dataBytes: number;
}

export class InvalidWavError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidWavError";
  }
}

const MIN_SAMPLE_RATE = 8000;
const MAX_SAMPLE_RATE = 192000;
const MAX_CHANNELS = 8;

function text(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

/** The format and length of a 16-bit PCM WAV file. Throws InvalidWavError for anything else. */
export function readWavInfo(bytes: Uint8Array): WavInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12 || text(view, 0, 4) !== "RIFF" || text(view, 8, 4) !== "WAVE") {
    throw new InvalidWavError("Not a WAV file");
  }

  let format: { sampleRate: number; channels: number } | null = null;
  let offset = 12;
  // A WAV file is a list of chunks, each an id, a size and its contents.
  while (offset + 8 <= bytes.byteLength) {
    const id = text(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.byteLength) throw new InvalidWavError("Bad format chunk");
      const encoding = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if (encoding !== 1 || bitsPerSample !== 16) {
        throw new InvalidWavError("Only 16-bit PCM WAV is accepted");
      }
      if (channels < 1 || channels > MAX_CHANNELS) {
        throw new InvalidWavError(`Unsupported channel count: ${channels}`);
      }
      if (sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE) {
        throw new InvalidWavError(`Unsupported sample rate: ${sampleRate}`);
      }
      format = { sampleRate, channels };
    } else if (id === "data") {
      if (!format) throw new InvalidWavError("Samples come before the format chunk");
      if (body + size > bytes.byteLength) throw new InvalidWavError("The file is cut short");
      const frameBytes = format.channels * 2;
      if (size % frameBytes !== 0) throw new InvalidWavError("The samples end partway through");
      const frames = size / frameBytes;
      if (frames === 0) throw new InvalidWavError("The file has no samples");
      return {
        ...format,
        frames,
        durationSeconds: frames / format.sampleRate,
        dataOffset: body,
        dataBytes: size,
      };
    }
    // Chunks are padded to an even number of bytes.
    offset = body + size + (size % 2);
  }
  throw new InvalidWavError("No samples found");
}

/**
 * A waveform preview: splits the samples into `points` equal slices and
 * returns the loudest sample in each, from 0 to 1, rounded to 3 decimals so
 * it stays small. With several channels, the loudest channel wins.
 */
export function wavPeaks(bytes: Uint8Array, info: WavInfo, points: number): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frameBytes = info.channels * 2;
  return Array.from({ length: points }, (_, point) => {
    const from = Math.floor((point * info.frames) / points);
    const to = Math.max(from + 1, Math.floor(((point + 1) * info.frames) / points));
    let peak = 0;
    for (let frame = from; frame < to && frame < info.frames; frame++) {
      for (let channel = 0; channel < info.channels; channel++) {
        const sample = view.getInt16(info.dataOffset + frame * frameBytes + channel * 2, true);
        peak = Math.max(peak, Math.abs(sample) / 32768);
      }
    }
    return Math.round(Math.min(1, peak) * 1000) / 1000;
  });
}
