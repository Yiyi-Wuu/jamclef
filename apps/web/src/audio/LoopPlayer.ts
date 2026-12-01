// Plays one audio loop on repeat using the Web Audio API.
//
// How it works:
// - An AudioBufferSourceNode with `loop = true` repeats the sound sample-exactly,
//   with no gap, because the audio hardware does the repeating, not JavaScript.
// - A source node can only be started once, so every Play creates a new one.
// - WHEN it starts is decided by your chooseStartTime() in timing.ts.
import { chooseStartTime } from "./timing";

export class LoopPlayer {
  private source: AudioBufferSourceNode | null = null;
  private startedAt: number | null = null;

  constructor(
    private readonly context: AudioContext,
    private readonly buffer: AudioBuffer,
  ) {}

  /** The audio clock, in seconds. */
  get currentTime(): number {
    return this.context.currentTime;
  }

  /** The audio-clock time playback started, or null when stopped. */
  get startTime(): number | null {
    return this.startedAt;
  }

  get isPlaying(): boolean {
    return this.source !== null;
  }

  async play(): Promise<void> {
    if (this.source) return;

    // Browsers keep audio paused until the user clicks something.
    // play() is called from a click, so resuming here is allowed.
    if (this.context.state === "suspended") await this.context.resume();

    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true;
    source.connect(this.context.destination);

    const when = chooseStartTime(this.context.currentTime);
    source.start(when);

    this.source = source;
    this.startedAt = when;
  }

  stop(): void {
    if (!this.source) return;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
    this.startedAt = null;
  }
}
