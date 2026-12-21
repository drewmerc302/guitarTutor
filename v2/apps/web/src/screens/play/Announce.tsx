import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { usePlay } from "../../session";

/** Says again what the status region holds, for a refusal that has the same words as the one before. */
const Tell = createContext<() => void>(() => undefined);

/** Call it when an action was refused: the reason, which the session keeps in `message`, is announced again, also when it is the one from last time. */
export function useTell(): () => void {
  return useContext(Tell);
}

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
  const tell = useCallback(() => setAgain((n) => n + 1), []);
  const text = status === "loading" ? "Opening." : status === "ready" ? message : null;
  return (
    <Tell.Provider value={tell}>
      <div role="status" className="play-status">
        {text === null ? null : <p key={again}>{text}</p>}
      </div>
      {children}
    </Tell.Provider>
  );
}
