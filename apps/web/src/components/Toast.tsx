// A short message that slides up at the bottom of the screen and goes away
// by itself, like "Deleted Take 2 · Undo".
import { useEffect } from "react";

/** How long a message stays, in ms. */
const SHOWN_MS = 6000;

export interface ToastMessage {
  text: string;
  action?: { label: string; run: () => void };
}

export function Toast({ message, onDone }: { message: ToastMessage; onDone: () => void }) {
  // A new message restarts the timer.
  useEffect(() => {
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="toast" role="status">
      <span>{message.text}</span>
      {message.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            message.action?.run();
          }}
        >
          {message.action.label}
        </button>
      )}
    </div>
  );
}
