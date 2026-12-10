// Downloads an audio file and decodes it into an AudioBuffer: the raw sound
// samples held in memory, ready to play with no delay.
export async function loadAudio(context: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load audio from ${url} (HTTP ${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  return context.decodeAudioData(bytes);
}

/** A saved file's links: the WAV always, and its FLAC copy once the worker has made it. */
export interface SavedAudio {
  audioUrl: string;
  flacUrl: string | null;
}

/**
 * Loads the smaller FLAC copy when there is one, and the WAV otherwise. If
 * the FLAC fails to download or this browser can't decode it, the WAV is used
 * instead. Both hold exactly the same samples, so timing is the same either way.
 */
export async function loadSavedAudio(
  context: BaseAudioContext,
  { audioUrl, flacUrl }: SavedAudio,
): Promise<AudioBuffer> {
  if (flacUrl) {
    try {
      return await loadAudio(context, flacUrl);
    } catch (error) {
      console.warn("Couldn't load the FLAC copy, using the WAV instead", error);
    }
  }
  return loadAudio(context, audioUrl);
}
