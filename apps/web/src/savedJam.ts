// Saving the mix to the API, and rebuilding a saved mix in the player.
// Audio is saved untouched and the mix as numbers, so a reopened jam stays editable.
import { loopSeconds, MAX_LAYER_NAME_LENGTH } from "@jamclef/shared";
import type { Layer, LayerMix } from "@jamclef/shared";
import { addLayer, createJam, uploadAudio, uploadCover } from "./api/jamApi";
import { createLayerBuffer } from "./audio/layerBuffer";
import { wrapTime } from "./audio/layerOffset";
import { loadSavedAudio } from "./audio/loadAudio";
import { loudnessGain } from "./audio/loudness";
import { LOOP_TRACK_ID } from "./audio/LoopPlayer";
import type { LoopPlayer, TrackInfo } from "./audio/LoopPlayer";
import type { LoopTiming } from "./audio/timing";
import { mixToMono } from "./audio/uploadLayer";
import { channelsOf, encodeWav } from "./audio/wav";

/** How many tracks' audio has been uploaded so far, out of how many. */
export interface SaveProgress {
  done: number;
  total: number;
}

/** A track's mix settings, clamped to the loop (rounding can overshoot it slightly). */
export function mixOf(track: TrackInfo, loopLength: number): LayerMix {
  const trimEnd = Math.min(track.trimEnd, loopLength);
  return {
    volume: track.volume,
    muted: track.muted,
    offset: wrapTime(track.offset, loopLength),
    trimStart: Math.min(track.trimStart, trimEnd),
    trimEnd,
    audioStart: track.audioStart,
  };
}

/** The audio to store for a track: an upload's whole file, otherwise its loop. */
function audioOf(track: TrackInfo): Blob {
  const rate = track.buffer.sampleRate;
  return track.fullAudio
    ? encodeWav([track.fullAudio], rate)
    : encodeWav(channelsOf(track.buffer), rate);
}

/** Uploads run this many at a time: faster than one by one, lighter than all at once. */
const PARALLEL_UPLOADS = 3;

/** Runs `task` on every item, at most `limit` at a time, keeping results in order. */
async function mapWithLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Uploads all audio, then saves the jam and its layers in one request, so a
 * failure never leaves a half-saved jam. Returns the new jam's id.
 */
export async function saveJam(
  loop: { title: string; timing: LoopTiming; cover?: Blob | null },
  tracks: TrackInfo[],
  onProgress: (progress: SaveProgress) => void = () => {},
): Promise<string> {
  const loopTrack = tracks.find((track) => track.id === LOOP_TRACK_ID);
  if (!loopTrack) throw new Error("There's no loop to save");
  const layers = tracks.filter((track) => track.id !== LOOP_TRACK_ID);
  const loopLength = loopSeconds(loop.timing);
  const progress = { done: 0, total: 1 + layers.length };
  onProgress({ ...progress });

  // The cover picture is small, so it uploads alongside the audio.
  const [coverKey, [loopKey, ...layerKeys]] = await Promise.all([
    loop.cover ? uploadCover(loop.cover) : undefined,
    mapWithLimit([loopTrack, ...layers], PARALLEL_UPLOADS, async (track) => {
      const audioKey = await uploadAudio(audioOf(track));
      progress.done += 1;
      onProgress({ ...progress });
      return audioKey;
    }),
  ]);

  const jam = await createJam({
    title: loop.title,
    timing: loop.timing,
    audioKey: loopKey ?? "",
    layers: layers.map((track, i) => ({
      name: track.name.slice(0, MAX_LAYER_NAME_LENGTH),
      kind: track.fullAudio ? "upload" : "take",
      mix: mixOf(track, loopLength),
      audioKey: layerKeys[i] ?? "",
    })),
    ...(coverKey ? { coverKey } : {}),
  });
  return jam.id;
}

/**
 * Adds tracks to a jam that's already saved, as new layers after its
 * existing ones. Layers from anyone but the owner wait for the owner's
 * approval. Each layer is its own request, so if one fails the ones before
 * it stay saved. Returns the saved layers in the same order as `tracks`.
 */
export async function addLayers(
  jamId: string,
  timing: LoopTiming,
  tracks: TrackInfo[],
  onProgress: (progress: SaveProgress) => void = () => {},
): Promise<Layer[]> {
  const loopLength = loopSeconds(timing);
  const progress = { done: 0, total: tracks.length };
  onProgress({ ...progress });

  const keys = await mapWithLimit(tracks, PARALLEL_UPLOADS, async (track) => {
    const audioKey = await uploadAudio(audioOf(track));
    progress.done += 1;
    onProgress({ ...progress });
    return audioKey;
  });

  // One at a time, so the layers keep their order in the mix.
  const saved: Layer[] = [];
  for (const [i, track] of tracks.entries()) {
    saved.push(
      await addLayer(jamId, {
        name: track.name.slice(0, MAX_LAYER_NAME_LENGTH),
        kind: track.fullAudio ? "upload" : "take",
        mix: mixOf(track, loopLength),
        audioKey: keys[i] ?? "",
      }),
    );
  }
  return saved;
}

/** The player's id for a layer loaded from the API. */
export function savedTrackId(layerId: string): string {
  return `saved-${layerId}`;
}

/** Downloads saved layers in parallel and adds them to the player in order. */
export async function restoreLayers(player: LoopPlayer, layers: Layer[]): Promise<void> {
  const context = player.audioContext;
  const decoded = await Promise.all(
    layers.map(async (layer) => mixToMono(channelsOf(await loadSavedAudio(context, layer)))),
  );

  layers.forEach((layer, i) => {
    const samples = decoded[i] ?? new Float32Array(0);
    const id = savedTrackId(layer.id);
    const buffer = createLayerBuffer(context, samples, 0, player.loopFrames);
    if (layer.kind === "upload") {
      player.addLayer(id, layer.name, buffer, samples);
      player.setAudioStart(id, layer.mix.audioStart);
    } else {
      player.addLayer(id, layer.name, buffer);
      player.setOffset(id, layer.mix.offset);
    }
    player.setTrim(id, layer.mix.trimStart, layer.mix.trimEnd);
    player.setVolume(id, layer.mix.volume);
    player.setMuted(id, layer.mix.muted);
    player.setLoudnessGain(id, loudnessGain(layer.loudnessLufs));
  });
}
