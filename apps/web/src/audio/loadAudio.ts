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
