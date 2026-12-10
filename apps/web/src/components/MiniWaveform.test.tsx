import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { hasSound, MiniWaveform, waveformPath } from "./MiniWaveform";

describe("waveformPath", () => {
  it("traces the peaks above the middle and back below it", () => {
    expect(waveformPath([0.5, 1])).toBe("M0 1L0.5 0.500L1.5 0.000L2 1L1.5 2.000L0.5 1.500Z");
  });

  it("keeps silent parts as a thin line", () => {
    expect(waveformPath([0])).toBe("M0 1L0.5 0.980L1 1L0.5 1.020Z");
  });

  it("draws nothing without peaks", () => {
    expect(waveformPath([])).toBe("");
  });
});

describe("hasSound", () => {
  it("is false for missing or silent peaks", () => {
    expect(hasSound(null)).toBe(false);
    expect(hasSound([0, 0.005])).toBe(false);
    expect(hasSound([0, 0.3])).toBe(true);
  });
});

describe("MiniWaveform", () => {
  it("is hidden from screen readers, since it's only decoration", () => {
    const html = renderToString(<MiniWaveform peaks={[0.2, 0.4]} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('viewBox="0 0 2 2"');
  });
});
