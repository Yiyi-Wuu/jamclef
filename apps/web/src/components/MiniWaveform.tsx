// A small waveform for a jam card, drawn from the peaks the worker measured.
// It's an SVG shape, so it scales to any width without blurring.

/**
 * An SVG path that draws `peaks` (0 to 1) as a shape mirrored round the
 * middle line, in a box `peaks.length` wide and 2 high. The middle is y = 1.
 */
export function waveformPath(peaks: number[]): string {
  if (peaks.length === 0) return "";
  // A minimum height keeps quiet parts visible as a thin line.
  const height = (peak: number) => Math.max(0.02, Math.min(1, peak));
  const top = peaks.map((peak, x) => `L${x + 0.5} ${(1 - height(peak)).toFixed(3)}`);
  const bottom = peaks.map((peak, x) => `L${x + 0.5} ${(1 + height(peak)).toFixed(3)}`).reverse();
  return `M0 1${top.join("")}L${peaks.length} 1${bottom.join("")}Z`;
}

/** True when there's something to see: a loop that isn't all silence. */
export function hasSound(peaks: number[] | null): peaks is number[] {
  return peaks !== null && peaks.some((peak) => peak > 0.01);
}

export function MiniWaveform({ peaks }: { peaks: number[] }) {
  return (
    <svg
      className="mini-waveform"
      viewBox={`0 0 ${peaks.length} 2`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={waveformPath(peaks)} />
    </svg>
  );
}
