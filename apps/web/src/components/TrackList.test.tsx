import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TrackInfo } from "../audio/LoopPlayer";
import { TrackList } from "./TrackList";
import type { TrackReview } from "./TrackList";

// A stand-in for an AudioBuffer: one second of silence at 48 kHz.
const buffer = {
  length: 48000,
  sampleRate: 48000,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(48000),
} as unknown as AudioBuffer;

function track(overrides: Partial<TrackInfo> & Pick<TrackInfo, "id" | "name">): TrackInfo {
  return {
    volume: 1,
    muted: false,
    offset: 0,
    trimStart: 0,
    trimEnd: 8,
    buffer,
    fullAudio: null,
    audioStart: 0,
    ...overrides,
  };
}

const tracks = [
  track({ id: "loop", name: "Sample beat" }),
  track({ id: "take-1", name: "Take 1", volume: 0.5, muted: true, offset: 0.012 }),
];

function render(list: TrackInfo[] = tracks, initialOpenStripId: string | null = null) {
  const noop = () => {};
  return renderToString(
    <TrackList
      tracks={list}
      loopDuration={8}
      timing={{ bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 }}
      getPlayhead={() => null}
      fixedTrackIds={["loop"]}
      onVolumeChange={noop}
      onMutedChange={noop}
      onOffsetChange={noop}
      onTrimChange={noop}
      onAudioStartChange={noop}
      onDelete={noop}
      initialOpenStripId={initialOpenStripId}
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

  it("shows which part of an uploaded file a layer plays", () => {
    // Two seconds of file for a one-second layer, starting 0.5 s in.
    const upload = track({
      id: "upload-1",
      name: "Song",
      fullAudio: new Float32Array(96000),
      audioStart: 0.5,
    });
    expect(render([upload], "upload-1")).toContain("Playing 0:00.5–0:01.5 of 0:02.0");
  });

  it("shows where an upload has been slid instead of a rotation", () => {
    const later = track({
      id: "u",
      name: "Song",
      fullAudio: new Float32Array(96000),
      audioStart: 4,
    });
    const delayed = track({
      id: "u",
      name: "Song",
      fullAudio: new Float32Array(96000),
      audioStart: -1.2,
    });
    expect(render([later])).toContain("from 0:04.0");
    expect(render([delayed])).toContain("starts +1.2 s");
  });

  it("shows only the part of the file that's in the box when it hangs off the start", () => {
    const upload = track({
      id: "upload-1",
      name: "Song",
      fullAudio: new Float32Array(96000),
      audioStart: -0.5,
    });
    expect(render([upload], "upload-1")).toContain("Playing 0:00.0–0:00.5 of 0:02.0");
  });

  it("doesn't show a file strip for recorded takes", () => {
    expect(render()).not.toContain("Playing 0:");
  });

  it("keeps an upload's song strip closed until its label is clicked", () => {
    const upload = track({ id: "upload-1", name: "Song", fullAudio: new Float32Array(96000) });
    const html = render([upload]);
    expect(html).not.toContain("Playing 0:");
    expect(html).toContain('aria-expanded="false"');
  });
});

describe("TrackList reviews", () => {
  const noop = () => {};
  function renderReviews(reviews: Record<string, TrackReview>, owner: boolean) {
    return renderToString(
      <TrackList
        tracks={tracks}
        loopDuration={8}
        timing={{ bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 }}
        getPlayhead={() => null}
        fixedTrackIds={["loop"]}
        onVolumeChange={noop}
        onMutedChange={noop}
        onOffsetChange={noop}
        onTrimChange={noop}
        onAudioStartChange={noop}
        onDelete={noop}
        reviews={reviews}
        {...(owner ? { onReview: noop } : {})}
      />,
    );
  }

  it("gives the owner Approve and Decline on a pending layer", () => {
    const html = renderReviews({ "take-1": { status: "pending", author: "Ben" } }, true);
    expect(html).toContain("Waiting for the owner · by Ben");
    expect(html).toContain("Approve Take 1");
    expect(html).toContain("Decline Take 1");
  });

  it("only shows the status to anyone else", () => {
    const html = renderReviews({ "take-1": { status: "pending", author: "Ben" } }, false);
    expect(html).toContain("Waiting for the owner");
    expect(html).not.toContain("Approve");
  });

  it("marks a declined layer", () => {
    const html = renderReviews({ "take-1": { status: "declined", author: "Ben" } }, false);
    expect(html).toContain("Declined by the owner");
  });
});
