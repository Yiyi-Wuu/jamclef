// Saving the mix to the API, and rebuilding a saved mix in the player.
//
// Each track's audio is saved untouched: the loop, each recorded take as one
// loop, and each upload as the whole file. How it sits in the mix (volume,
// mute, offset, trim, audioStart) is saved separately as numbers, so a
// reopened jam can still be moved and trimmed.
import { loopSeconds, MAX_LAYER_NAME_LENGTH } from "@jamclef/shared";
import type { Layer, LayerMix } from "@jamclef/shared";
import { addLayer, createJam, uploadAudio } from "./api/jamApi";
import { createLayerBuffer } from "./audio/layerBuffer";
import { wrapTime } from "./audio/layerOffset";
import { loadAudio } from "./audio/loadAudio";
import { LOOP_TRACK_ID } from "./audio/LoopPlayer";
import type { LoopPlayer, TrackInfo } from "./audio/LoopPlayer";
import type { LoopTiming } from "./audio/timing";
import { mixToMono } from "./audio/uploadLayer";
import { channelsOf, encodeWav } from "./audio/wav";

/** How many tracks have been saved so far, out of how many. */
export interface SaveProgress {
  done: number;
  total: number;
}

/**
 * A track's mix settings, kept inside the jam's loop length. The player can
 * end a trim a hair past the loop through rounding, which the API would refuse.
 */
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

/**
 * Saves the loop and every layer as a new jam and returns its id. Tracks are
 * saved one at a time, in mix order, so the saved layers keep that order.
 */
export async function saveJam(
  loop: { title: string; timing: LoopTiming },
  tracks: TrackInfo[],
  onProgress: (progress: SaveProgress) => void = () => {},
): Promise<string> {
  const loopTrack = tracks.find((track) => track.id === LOOP_TRACK_ID);
  if (!loopTrack) throw new Error("There's no loop to save");
  const layers = tracks.filter((track) => track.id !== LOOP_TRACK_ID);
  const loopLength = loopSeconds(loop.timing);
  const progress = { done: 0, total: 1 + layers.length };
  onProgress({ ...progress });

  const jam = await createJam({
    title: loop.title,
    timing: loop.timing,
    audioKey: await uploadAudio(audioOf(loopTrack)),
  });
  progress.done += 1;
  onProgress({ ...progress });

  for (const track of layers) {
    await addLayer(jam.id, {
      name: track.name.slice(0, MAX_LAYER_NAME_LENGTH),
      kind: track.fullAudio ? "upload" : "take",
      mix: mixOf(track, loopLength),
      audioKey: await uploadAudio(audioOf(track)),
    });
    progress.done += 1;
    onProgress({ ...progress });
  }
  return jam.id;
}

/**
 * Downloads saved layers and adds them to the player with their mix settings.
 * Downloads run side by side; layers are added in their saved order.
 */
export async function restoreLayers(player: LoopPlayer, layers: Layer[]): Promise<void> {
  const context = player.audioContext;
  const decoded = await Promise.all(
    layers.map(async (layer) => mixToMono(channelsOf(await loadAudio(context, layer.audioUrl)))),
  );

  layers.forEach((layer, i) => {
    const samples = decoded[i] ?? new Float32Array(0);
    const id = `saved-${layer.id}`;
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
  });
}
