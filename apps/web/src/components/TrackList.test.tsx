import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrackList } from "./TrackList";

// A stand-in for an AudioBuffer: one second of silence.
const buffer = {
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(48000),
} as unknown as AudioBuffer;

const tracks = [
  {
    id: "loop",
    name: "Sample beat",
    volume: 1,
    muted: false,
    offset: 0,
    trimStart: 0,
    trimEnd: 8,
    buffer,
  },
  {
    id: "take-1",
    name: "Take 1",
    volume: 0.5,
    muted: true,
    offset: 0.012,
    trimStart: 0,
    trimEnd: 8,
    buffer,
  },
];

function render() {
  const noop = () => {};
  return renderToString(
    <TrackList
      tracks={tracks}
      loopDuration={8}
      timing={{ bpm: 120, beatsPerBar: 4, bars: 4 }}
      getPlayhead={() => null}
      fixedTrackIds={["loop"]}
      onVolumeChange={noop}
      onMutedChange={noop}
      onOffsetChange={noop}
      onTrimChange={noop}
      onDelete={noop}
    />,
  );
}

describe("TrackList", () => {
  it("shows a row for each track", () => {
    const html = render();
    expect(html).toContain("Sample beat");
    expect(html).toContain("Take 1");
  });

  it("offers Unmute for a muted track", () => {
    expect(render()).toContain("Unmute");
  });

  it("offers Delete only for tracks that aren't fixed", () => {
    const html = render();
    expect(html).toContain("Delete Take 1");
    expect(html).not.toContain("Delete Sample beat");
  });

  it("shows how far a layer has been moved", () => {
    expect(render()).toContain("+12 ms");
  });

  it("lets layers be dragged but not the loop", () => {
    const html = render();
    expect(html).toContain('aria-label="Take 1 position"');
    expect(html).not.toContain('aria-label="Sample beat position"');
  });
});
