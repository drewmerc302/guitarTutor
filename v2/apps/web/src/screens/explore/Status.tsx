import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { ExploreState } from "../../session";
import { standingWords, type Words } from "./say";

/** How long the words hold still before they are said, so that a burst of taps is read once. */
export const SETTLE_MS = 400;

/** Something the screen says once because the player pressed something: its words come from the state after the press. */
type Say = (words: (state: ExploreState) => Words) => void;

interface Pressed {
  words: (state: ExploreState) => Words;
  /** What the screen stood on once the press had been drawn: the words go when it moves on. `null` until then. */
  bound: string | null;
}

const Nobody: Say = () => undefined;
const SayContext = createContext<Say>(Nobody);
const ShownContext = createContext<Words>({ text: "", seen: false });

/** Says something once, after a press. */
export function useSay(): Say {
  return useContext(SayContext);
}

/**
 * The one place the screen speaks from: a polite region that is always there.
 * Its words settle for a moment and are only changed when they are different,
 * so that nothing competes and nothing is said twice. What was just pressed
 * (a step, a move of the frets) wins over what the screen stands on until
 * either the lens or what it stands on changes.
 */
export function StatusProvider({ state, children }: { state: ExploreState; children: ReactNode }): ReactNode {
  const standing = standingWords(state);
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const key = `${state.title}\n${standing.text}`;
  useEffect(() => {
    if (pressed === null) return;
    if (pressed.bound === null) setPressed({ ...pressed, bound: key });
    else if (pressed.bound !== key) setPressed(null);
  }, [pressed, key]);
  const say = useCallback<Say>((words) => setPressed({ words, bound: null }), []);

  const live = pressed !== null && (pressed.bound === null || pressed.bound === key) ? pressed : null;
  const target: Words = live === null ? standing : live.words(state);
  const [shown, setShown] = useState<Words>(target);
  useEffect(() => {
    if (target.text === shown.text && target.seen === shown.seen) return undefined;
    const timer = setTimeout(() => setShown({ text: target.text, seen: target.seen }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [target.text, target.seen, shown.text, shown.seen]);

  return (
    <SayContext value={say}>
      <ShownContext value={shown}>{children}</ShownContext>
    </SayContext>
  );
}

/** The region itself, mounted once and for good, where the screen wants its words seen. */
export function StatusRegion(): ReactNode {
  const shown = useContext(ShownContext);
  return (
    <div role="status" className="explore-status">
      <span className={shown.seen ? undefined : "op-hidden"}>{shown.text}</span>
    </div>
  );
}
