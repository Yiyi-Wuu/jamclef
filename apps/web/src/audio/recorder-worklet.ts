// AudioWorklet processor that records microphone input on the audio thread.
//
// It runs once per render quantum (128 samples, about 3 ms at 48 kHz) on the
// same clock as playback, so every recorded sample has an exact AudioContext
// frame number. Samples are sent to the page in batches to keep messages rare.
import type { RecorderCommand, RecorderEvent } from "./recorderMessages";

// Globals that exist inside AudioWorkletGlobalScope but not in the DOM types.
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  abstract process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare const currentFrame: number;

const RENDER_QUANTUM = 128;
const BATCH_FRAMES = 4096;

class TakeRecorderProcessor extends AudioWorkletProcessor {
  /** The take being recorded, or null when idle. */
  private takeId: number | null = null;
  private stopAtFrame = 0;
  private batch: Float32Array[] = [];
  private batchFrames = 0;
  private batchFirstFrame = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<RecorderCommand>) => {
      const command = event.data;
      if (command.type === "start") {
        this.reset();
        this.takeId = command.takeId;
        this.stopAtFrame = command.stopAtFrame;
        return;
      }
      if (command.takeId !== this.takeId) return;
      if (command.type === "stop") this.finish(currentFrame);
      else this.reset();
    };
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.takeId === null) return true;

    // If the mic delivers nothing for a moment, record silence so the
    // take stays continuous and its timing stays exact.
    const input = inputs[0]?.[0] ?? new Float32Array(RENDER_QUANTUM);

    if (this.batchFrames === 0) this.batchFirstFrame = currentFrame;
    this.batch.push(input.slice());
    this.batchFrames += input.length;

    const endFrame = currentFrame + input.length;
    if (endFrame >= this.stopAtFrame) {
      this.finish(endFrame);
    } else if (this.batchFrames >= BATCH_FRAMES) {
      this.flush();
    }
    return true;
  }

  /** Sends what's left of the take, then tells the page it's done. */
  private finish(endFrame: number): void {
    const takeId = this.takeId;
    if (takeId === null) return;
    this.flush();
    this.send({ type: "done", takeId, endFrame });
    this.reset();
  }

  private reset(): void {
    this.takeId = null;
    this.batch = [];
    this.batchFrames = 0;
  }

  private flush(): void {
    if (this.takeId === null || this.batchFrames === 0) return;
    const samples = new Float32Array(this.batchFrames);
    let offset = 0;
    for (const block of this.batch) {
      samples.set(block, offset);
      offset += block.length;
    }
    this.send({ type: "chunk", takeId: this.takeId, firstFrame: this.batchFirstFrame, samples }, [
      samples.buffer,
    ]);
    this.batch = [];
    this.batchFrames = 0;
  }

  private send(event: RecorderEvent, transfer: Transferable[] = []): void {
    this.port.postMessage(event, transfer);
  }
}

registerProcessor("take-recorder", TakeRecorderProcessor);
