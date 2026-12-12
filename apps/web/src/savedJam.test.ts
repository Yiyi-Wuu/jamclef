import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOP_TRACK_ID } from "./audio/LoopPlayer";
import type { TrackInfo } from "./audio/LoopPlayer";
import { addLayers, mixOf, saveJam } from "./savedJam";

// 120 BPM, 4/4, 4 bars: the loop is 8 s.
const LOOP = {
  title: "Sunday groove",
  timing: { bpm: 120, beatsPerBar: 4, beatUnit: 4 as const, bars: 4 },
};
const RATE = 8000;
const JAM_ID = "6f1c2a52-0d6e-4a8b-9a43-5b1d3f0e2c11";

function fakeBuffer(channels: number, frames = 10): AudioBuffer {
  return {
    sampleRate: RATE,
    length: frames,
    numberOfChannels: channels,
    getChannelData: () => new Float32Array(frames),
  } as unknown as AudioBuffer;
}

function track(overrides: Partial<TrackInfo>): TrackInfo {
  return {
    id: "take-1",
    name: "Take 1",
    volume: 1,
    muted: false,
    offset: 0,
    trimStart: 0,
    trimEnd: 8,
    buffer: fakeBuffer(1),
    fullAudio: null,
    audioStart: 0,
    ...overrides,
  };
}

/**
 * Stands in for the network: answers each API call the way the server would
 * and records every request.
 */
function fakeNetwork() {
  const requests: { method: string; url: string; body: unknown }[] = [];
  let keys = 0;
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
      requests.push({ method, url, body });

      if (url === "/api/audio-uploads") {
        keys += 1;
        const audioKey = `audio/00000000-0000-4000-8000-00000000000${keys}.wav`;
        return reply({ audioKey, uploadUrl: `http://storage.test/${audioKey}` }, 201);
      }
      if (method === "PUT") return new Response(null, { status: 200 });
      const now = "2026-12-05T10:00:00.000Z";
      const me = { id: "user-1", name: "Ada" };
      if (url === "/api/jams") {
        const jam = {
          id: JAM_ID,
          ...body,
          owner: me,
          access: "link",
          canAddLayers: true,
          isHidden: false,
          audioUrl: "http://storage.test/a",
          flacUrl: null,
          loudnessLufs: null,
          coverUrl: null,
        };
        return reply({ ...jam, layers: [], createdAt: now }, 201);
      }
      const layer = {
        id: JAM_ID,
        jamId: JAM_ID,
        ...body,
        audioUrl: "http://storage.test/b",
        flacUrl: null,
        loudnessLufs: null,
      };
      return reply({ ...layer, status: "approved", author: me, createdAt: now }, 201);
    }),
  );
  return requests;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mixOf", () => {
  it("copies the track's mix settings", () => {
    const mix = mixOf(track({ volume: 0.5, muted: true, offset: 1, trimStart: 2, trimEnd: 6 }), 8);
    expect(mix).toEqual({
      volume: 0.5,
      muted: true,
      offset: 1,
      trimStart: 2,
      trimEnd: 6,
      audioStart: 0,
    });
  });

  it("keeps a trim that ends a hair past the loop inside it", () => {
    expect(mixOf(track({ trimEnd: 8.0000001 }), 8).trimEnd).toBe(8);
  });
});

describe("saveJam", () => {
  it("uploads every track's audio, then saves the jam and its layers in one request", async () => {
    const requests = fakeNetwork();
    const tracks = [
      track({ id: LOOP_TRACK_ID, name: "Loop", buffer: fakeBuffer(2) }),
      track({ id: "take-1", name: "Bass", offset: 0.5 }),
      track({ id: "upload-1", name: "Song", fullAudio: new Float32Array(40), audioStart: 4 }),
    ];

    const id = await saveJam(LOOP, tracks);

    expect(id).toBe(JAM_ID);
    const saves = requests.filter((r) => r.url.startsWith("/api/jams"));
    expect(saves.map((r) => `${r.method} ${r.url}`)).toEqual(["POST /api/jams"]);
    expect(requests.at(-1)).toBe(saves[0]);
    expect(requests.filter((r) => r.method === "PUT")).toHaveLength(3);

    // Upload sizes: the stereo loop, the mono take, and the upload's whole file.
    const sizes = requests
      .filter((r) => r.url === "/api/audio-uploads")
      .map((r) => (r.body as { byteSize: number }).byteSize)
      .sort((a, b) => a - b);
    expect(sizes).toEqual([44 + 10 * 2, 44 + 10 * 2 * 2, 44 + 40 * 2].sort((a, b) => a - b));

    const body = saves[0]?.body as { audioKey: string; layers: { audioKey: string }[] };
    expect(body).toMatchObject({
      title: "Sunday groove",
      timing: LOOP.timing,
      layers: [
        { name: "Bass", kind: "take", mix: { offset: 0.5 } },
        { name: "Song", kind: "upload", mix: { audioStart: 4 } },
      ],
    });
    // Each track points at a different uploaded file.
    const keys = [body.audioKey, ...body.layers.map((layer) => layer.audioKey)];
    expect(new Set(keys).size).toBe(3);
  });

  it("reports progress after each track", async () => {
    fakeNetwork();
    const progress: string[] = [];
    await saveJam(
      LOOP,
      [track({ id: LOOP_TRACK_ID }), track({ id: "take-1" })],
      ({ done, total }) => progress.push(`${done}/${total}`),
    );
    expect(progress).toEqual(["0/2", "1/2", "2/2"]);
  });

  it("passes on the server's error message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Jam not found." }), { status: 404 })),
    );
    await expect(saveJam(LOOP, [track({ id: LOOP_TRACK_ID })])).rejects.toThrow("Jam not found.");
  });
});

describe("addLayers", () => {
  it("uploads the new tracks and adds them to the saved jam in order", async () => {
    const requests = fakeNetwork();
    const layers = await addLayers(JAM_ID, LOOP.timing, [
      track({ id: "take-1", name: "Bass" }),
      track({ id: "take-2", name: "Drums" }),
    ]);

    expect(requests.filter((r) => r.method === "PUT")).toHaveLength(2);
    const adds = requests.filter((r) => r.url === `/api/jams/${JAM_ID}/layers`);
    expect(adds.map((r) => (r.body as { name: string }).name)).toEqual(["Bass", "Drums"]);
    expect(layers.map((layer) => layer.name)).toEqual(["Bass", "Drums"]);
  });
});
