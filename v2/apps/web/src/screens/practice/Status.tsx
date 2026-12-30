import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTopSheet } from "../../parts";

/** What the screen says to a reader of the screen and not to the eye, and who is listening. */
interface Said {
  say(text: string): void;
  get(): string;
  subscribe(listener: () => void): () => void;
}

/** The same words said twice are still said twice: a reader announces a change of text, so every other one ends in a space that does not break. */
const REPEAT = "\u00a0";

function makeSaid(): Said {
  let text = "";
  let again = false;
  const listeners = new Set<() => void>();
  return {
    say(next) {
      again = !again;
      text = again ? next : `${next}${REPEAT}`;
      for (const listener of [...listeners]) listener();
    },
    get: () => text,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const SaidContext = createContext<Said | null>(null);

const NOTHING = (): void => undefined;

/** Gives the screen one status line to say things in. The line itself is {@link StatusLine}; this part never draws again when something is said. */
export function SaidProvider({ children }: { readonly children: ReactNode }): ReactNode {
  const [said] = useState(makeSaid);
  return <SaidContext value={said}>{children}</SaidContext>;
}

/** Says `text` in the status line. */
export function useSay(): (text: string) => void {
  const said = useContext(SaidContext);
  return said === null ? NOTHING : said.say;
}

/** The status line: always there, so that a reader is listening when the first thing is said, and not on screen. While a sheet is open it is in the sheet: a reader hears nothing of the page behind it. */
export function StatusLine(): ReactNode {
  const said = useContext(SaidContext);
  const text = useSyncExternalStore(
    (listener) => said?.subscribe(listener) ?? (() => undefined),
    () => said?.get() ?? "",
    () => "",
  );
  const sheet = useTopSheet();
  const line = (
    <p className="op-hidden" role="status" data-part="status">
      {text}
    </p>
  );
  return sheet === null ? line : createPortal(line, sheet);
}

/** What is wrong with one field, to show under it. The same words a second time still change, so that they are announced again. */
export function useFieldError(): { readonly text: string | undefined; show(message: string): void; clear(): void } {
  const [shown, setShown] = useState<{ message: string; count: number } | null>(null);
  return {
    text: shown === null ? undefined : shown.count % 2 === 0 ? shown.message : `${shown.message}${REPEAT}`,
    show: (message) => setShown((was) => ({ message, count: (was?.count ?? 0) + 1 })),
    clear: () => setShown(null),
  };
}
