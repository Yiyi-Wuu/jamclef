// Records microphone takes through the recorder worklet.
//
// - The mic is opened with echo cancellation, noise suppression and automatic
//   gain turned off. Those browser features add delay and change the sound,
//   which would throw off timing.
// - The worklet output goes through a silent gain node to the speakers. That
//   keeps the browser processing it without playing the mic out loud.
import type { RecorderCommand, RecorderEvent } from "./recorderMessages";
import recorderWorkletUrl from "./recorder-worklet.ts?worker&url";

/** A finished recording plus the timing facts needed to line it up. */
export interface RecordedTake {
  samples: Float32Array;
  sampleRate: number;
  /** AudioContext time at which the worklet received the first sample. */
  firstSampleTime: number;
  /** Delay between the audio graph and the audio hardware, in seconds. */
  baseLatency: number | null;
  /** Delay from the audio hardware to the speakers or headphones, in seconds. */
  outputLatency: number | null;
  /** Delay the browser reports for the microphone, in seconds. */
  inputLatency: number | null;
}

export class RecordingCancelledError extends Error {
  constructor() {
    super("Recording was cancelled");
    this.name = "RecordingCancelledError";
  }
}

const workletLoaded = new WeakSet<BaseAudioContext>();

function latencyOrNull(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export class TakeRecorder {
  private readonly source: MediaStreamAudioSourceNode;
  private readonly node: AudioWorkletNode;
  private readonly silent: GainNode;
  private nextTakeId = 1;
  private pending: {
    takeId: number;
    chunks: { firstFrame: number; samples: Float32Array }[];
    resolve: (take: RecordedTake) => void;
    reject: (error: Error) => void;
  } | null = null;

  /** Loads the worklet and asks for microphone access. */
  static async create(context: AudioContext): Promise<TakeRecorder> {
    if (!workletLoaded.has(context)) {
      await context.audioWorklet.addModule(recorderWorkletUrl);
      workletLoaded.add(context);
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    return new TakeRecorder(context, stream);
  }

  private constructor(
    private readonly context: AudioContext,
    private readonly stream: MediaStream,
  ) {
    this.source = context.createMediaStreamSource(stream);
    this.node = new AudioWorkletNode(context, "take-recorder", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    this.silent = context.createGain();
    this.silent.gain.value = 0;
    this.source.connect(this.node).connect(this.silent).connect(context.destination);
    this.node.port.onmessage = (event: MessageEvent<RecorderEvent>) => this.onEvent(event.data);
  }

  /** The browser's id for the microphone in use, or "" if it doesn't say. */
  get deviceId(): string {
    return this.stream.getAudioTracks()[0]?.getSettings().deviceId ?? "";
  }

  get isRecording(): boolean {
    return this.pending !== null;
  }

  /** Records from now until `stopAtTime` (AudioContext seconds). */
  record(stopAtTime: number): Promise<RecordedTake> {
    if (this.pending) return Promise.reject(new Error("Already recording"));
    const takeId = this.nextTakeId++;
    return new Promise((resolve, reject) => {
      this.pending = { takeId, chunks: [], resolve, reject };
      this.send({
        type: "start",
        takeId,
        stopAtFrame: Math.round(stopAtTime * this.context.sampleRate),
      });
    });
  }

  /** Ends the take now. The promise from record() resolves with what was recorded so far. */
  stop(): void {
    if (!this.pending) return;
    this.send({ type: "stop", takeId: this.pending.takeId });
  }

  /** Throws the take away. The promise from record() rejects with RecordingCancelledError. */
  cancel(): void {
    if (!this.pending) return;
    this.send({ type: "cancel", takeId: this.pending.takeId });
    this.pending.reject(new RecordingCancelledError());
    this.pending = null;
  }

  /** Releases the microphone. */
  close(): void {
    this.cancel();
    this.source.disconnect();
    this.node.disconnect();
    this.silent.disconnect();
    for (const track of this.stream.getTracks()) track.stop();
  }

  private onEvent(event: RecorderEvent): void {
    const pending = this.pending;
    // Ignore messages from a take that was cancelled while they were in flight.
    if (!pending || event.takeId !== pending.takeId) return;

    if (event.type === "chunk") {
      pending.chunks.push({ firstFrame: event.firstFrame, samples: event.samples });
      return;
    }

    this.pending = null;
    const first = pending.chunks[0];
    if (!first) {
      pending.reject(new Error("The recording was empty"));
      return;
    }

    const total = pending.chunks.reduce((sum, chunk) => sum + chunk.samples.length, 0);
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of pending.chunks) {
      samples.set(chunk.samples, offset);
      offset += chunk.samples.length;
    }

    const settings = this.stream.getAudioTracks()[0]?.getSettings() as
      (MediaTrackSettings & { latency?: number }) | undefined;

    pending.resolve({
      samples,
      sampleRate: this.context.sampleRate,
      firstSampleTime: first.firstFrame / this.context.sampleRate,
      baseLatency: latencyOrNull(this.context.baseLatency),
      outputLatency: latencyOrNull(this.context.outputLatency),
      inputLatency: latencyOrNull(settings?.latency),
    });
  }

  private send(command: RecorderCommand): void {
    this.node.port.postMessage(command);
  }
}
