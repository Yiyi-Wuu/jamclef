// Messages passed between the main page and the recorder worklet.
// The worklet runs on the browser's audio thread, so the two sides can only
// talk by sending messages to each other.
//
// Every message carries the take's ID. Messages can still be in flight after
// a take is cancelled, and the ID lets each side ignore ones from an old take.

/** Page → worklet. "stop" ends the take now and keeps it; "cancel" throws it away. */
export type RecorderCommand =
  | { type: "start"; takeId: number; stopAtFrame: number }
  | { type: "stop"; takeId: number }
  | { type: "cancel"; takeId: number };

/** Worklet → page. */
export type RecorderEvent =
  | { type: "chunk"; takeId: number; firstFrame: number; samples: Float32Array }
  | { type: "done"; takeId: number; endFrame: number };
