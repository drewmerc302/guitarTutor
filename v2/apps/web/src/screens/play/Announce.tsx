import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePlay } from "../../session";

/** Says again what the status region holds, for a refusal that has the same words as the one before. */
const Tell = createContext<() => void>(() => undefined);

/** Call it when an action was refused: the reason, which the session keeps in `message`, is announced again, also when it is the one from last time. */
export function useTell(): () => void {
  return useContext(Tell);
}

const Say = createContext<(text: string) => void>(() => undefined);

/** Says these words through the status region, once more each time it is called, also when they are the same as last time (the track that was chosen). */
export function useSay(): (text: string) => void {
  return useContext(Say);
}

/** How long the region has been there before "Opening." is put into it: a screen reader takes up a region a moment after it is mounted, and misses what was in it from the start. */
const OPENING_AFTER_MS = 150;

/**
 * The one status region of the screen, mounted whatever the screen shows, so
 * that a screen reader is already listening when something is put into it:
 * that a piece is opening, and why an action was refused. A new announcement is
 * a new element, which is what makes the same words said twice read out twice.
 * A failure is not said here but as an alert, by the screen that shows it.
 */
export function Announcer({ children }: { readonly children: ReactNode }): ReactNode {
  const status = usePlay((s) => s.status);
  const message = usePlay((s) => s.message);
  const [again, setAgain] = useState(0);
  const [opening, setOpening] = useState(false);
  // What the player did (played, paused, a loop set or cleared) is said once, when it changes: never while it plays.
  const playing = usePlay((s) => s.transport?.playing ?? null);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const loopWords = loop === null ? null : `Loop ${loop.fromBar === loop.toBar ? `bar ${String(loop.fromBar)}` : `bars ${String(loop.fromBar)} to ${String(loop.toBar)}`}`;
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null);
  const last = useRef<{ playing: boolean | null; loopWords: string | null } | null>(null);
  useEffect(() => {
    if (status !== "ready" || playing === null) {
      last.current = null;
      return undefined;
    }
    const before = last.current;
    last.current = { playing, loopWords };
    if (before === null) return undefined;
    const now: string[] = [];
    if (before.playing !== playing) now.push(playing ? "Playing" : "Paused");
    if (before.loopWords !== loopWords) now.push(loopWords ?? "Loop cleared");
    if (now.length === 0) return undefined;
    setSaid((s) => ({ text: now.join(". "), n: (s?.n ?? 0) + 1 }));
    return undefined;
  }, [status, playing, loopWords]);
  useEffect(() => {
    if (said === null) return undefined;
    const timer = window.setTimeout(() => setSaid(null), 1500);
    return () => window.clearTimeout(timer);
  }, [said]);
  useEffect(() => {
    if (status !== "loading") {
      setOpening(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setOpening(true), OPENING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [status]);
  const tell = useCallback(() => setAgain((n) => n + 1), []);
  const say = useCallback((words: string) => setSaid((s) => ({ text: words, n: (s?.n ?? 0) + 1 })), []);
  const text = status === "loading" ? (opening ? "Opening." : null) : status === "ready" ? message : null;
  return (
    <Tell.Provider value={tell}>
      <Say.Provider value={say}>
        <div role="status" className="play-status">
          {text === null ? null : <p key={again}>{text}</p>}
          {said === null ? null : <p key={`said-${String(said.n)}`}>{said.text}</p>}
        </div>
        {children}
      </Say.Provider>
    </Tell.Provider>
  );
}
