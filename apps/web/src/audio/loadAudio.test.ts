import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSavedAudio } from "./loadAudio";

const decoded = { duration: 8 } as AudioBuffer;

/** A context that decodes WAV, and decodes FLAC only if `decodesFlac`. */
function fakeContext(decodesFlac = true) {
  return {
    decodeAudioData: vi.fn(async (bytes: ArrayBuffer) => {
      const kind = new TextDecoder().decode(bytes);
      if (kind === "flac" && !decodesFlac)
        throw new DOMException("Unable to decode", "EncodingError");
      return decoded;
    }),
  } as unknown as BaseAudioContext;
}

/** fetch answers each URL with its last part ("wav" or "flac"), or a 404 for those in `missing`. */
function fakeFetch(missing: string[] = []) {
  const fetchMock = vi.fn(async (url: string) => {
    if (missing.includes(url)) return new Response(null, { status: 404 });
    return new Response(url.split(".").at(-1));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const urls = { audioUrl: "http://s/a.wav", flacUrl: "http://s/a.flac" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loadSavedAudio", () => {
  it("loads the FLAC when there is one", async () => {
    const fetchMock = fakeFetch();
    expect(await loadSavedAudio(fakeContext(), urls)).toBe(decoded);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([urls.flacUrl]);
  });

  it("loads the WAV when the FLAC isn't ready", async () => {
    const fetchMock = fakeFetch();
    await loadSavedAudio(fakeContext(), { ...urls, flacUrl: null });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([urls.audioUrl]);
  });

  it("falls back to the WAV when the browser can't decode FLAC", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = fakeFetch();
    expect(await loadSavedAudio(fakeContext(false), urls)).toBe(decoded);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([urls.flacUrl, urls.audioUrl]);
  });

  it("falls back to the WAV when the FLAC won't download", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeFetch([urls.flacUrl]);
    expect(await loadSavedAudio(fakeContext(), urls)).toBe(decoded);
  });

  it("fails when the WAV fails too", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeFetch([urls.flacUrl, urls.audioUrl]);
    await expect(loadSavedAudio(fakeContext(), urls)).rejects.toThrow(/HTTP 404/);
  });
});
