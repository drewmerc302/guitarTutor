import { useEffect, useState, type ReactNode } from "react";
import { usePlay } from "../../session";

/** What the browser lets the page do with sound: `locked` until the first tap or key press, `failed` when it could not be started at all. */
export type SoundState = "ready" | "locked" | "failed";

/** Gestures that wake the audio context; the player's own unlock listens for the same ones. */
const GESTURES = ["pointerdown", "keydown", "touchend"] as const;

/** True while the page has had no tap or key press: the browser keeps its sound locked until then. Where the browser cannot say, sound counts as ready. */
function lockedAtStart(): boolean {
  return typeof navigator !== "undefined" && navigator.userActivation !== undefined && !navigator.userActivation.hasBeenActive;
}

/** The sound state the screen shows: the one it is given, else what the browser's own rule says. */
export function useSound(given: SoundState | undefined): SoundState {
  const [locked, setLocked] = useState(lockedAtStart);
  useEffect(() => {
    if (!locked) return undefined;
    const open = (): void => setLocked(false);
    for (const type of GESTURES) window.addEventListener(type, open, { capture: true, passive: true, once: true });
    return () => {
      for (const type of GESTURES) window.removeEventListener(type, open, { capture: true });
    };
  }, [locked]);
  return given ?? (locked ? "locked" : "ready");
}

/** One line at the top of the screen: what was refused, and what is wrong with the sound. The picture and the transport go on working. */
export function Notice({ sound }: { sound: SoundState }): ReactNode {
  const message = usePlay((s) => s.message);
  const lines = [
    message,
    sound === "locked" ? "Sound starts when you tap or press a key." : null,
    sound === "failed" ? "Sound could not start. The picture keeps running without it." : null,
  ].filter((line): line is string => line !== null);
  if (lines.length === 0) return null;
  return (
    <div className="play-note" role="status">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
