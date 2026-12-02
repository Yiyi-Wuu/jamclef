// Shrinks audio down to one loudness value per column, for drawing a waveform.

/**
 * Splits the audio into `columns` equal slices and returns the loudest sample
 * in each slice (0 = silent, 1 = full). With several channels, the loudest
 * channel wins.
 */
export function computePeaks(channels: Float32Array[], columns: number): Float32Array {
  const peaks = new Float32Array(columns);
  const length = channels[0]?.length ?? 0;
  if (length === 0) return peaks;

  for (let column = 0; column < columns; column++) {
    const from = Math.floor((column * length) / columns);
    const to = Math.max(from + 1, Math.floor(((column + 1) * length) / columns));
    let peak = 0;
    for (const samples of channels) {
      for (let i = from; i < to && i < length; i++) {
        const value = Math.abs(samples[i] ?? 0);
        if (value > peak) peak = value;
      }
    }
    peaks[column] = Math.min(1, peak);
  }
  return peaks;
}
