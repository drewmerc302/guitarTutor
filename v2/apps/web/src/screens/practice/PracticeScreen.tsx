import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, LinkButton, Readout } from "../../design";
import { usePractice } from "../../session";
import { History } from "./History";
import { HowToPlay } from "./HowToPlay";
import { Picker } from "./Picker";
import { SaidProvider, StatusLine } from "./Status";
import { Stage } from "./Stage";
import { Transport } from "./Transport";
import { minutesWords } from "./words";
import "./practice.css";

export type View = "drill" | "history";

/**
 * Practice (UX-04a): one page. The drill's name as the title with Change beside it and today's minutes and History at
 * the right; the neck and tab (or what the drill looks like); how to play it; and the transport, pinned under all of
 * it and the same for every drill. `opens` is for a test that wants the History first.
 */
export function PracticeScreen({ opens = "drill" }: { readonly opens?: View }): ReactNode {
  const [view, setView] = useState<View>(opens);
  const [picking, setPicking] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const shownFirst = useRef(true);
  // Moving between the drill and History moves the focus with it: to the heading of the new view, and back to the link that was pressed.
  useEffect(() => {
    if (shownFirst.current) {
      shownFirst.current = false;
      return;
    }
    const at = page.current;
    if (at === null) return;
    if (view === "history") {
      const heading = at.querySelector("h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
    } else at.querySelector<HTMLElement>('[data-part="history-link"]')?.focus();
  }, [view]);
  const message = usePractice((s) => s.message);
  const messageField = usePractice((s) => s.messageField);
  const note = usePractice((s) => s.log.nextNote);
  return (
    <SaidProvider>
      <div ref={page} className="practice" data-screen="practice" data-view={view}>
        {view === "history" ? (
          <>
            <div className="practice-head">
              <div className="practice-head-title">
                <p className="practice-caption">Practicing</p>
                <Heading level={1} size={36}>
                  History
                </Heading>
              </div>
              <div className="practice-head-side">
                <LinkButton onClick={() => setView("drill")}>Back to the drill</LinkButton>
              </div>
            </div>
            <StatusLine />
            <History onStart={() => setView("drill")} />
          </>
        ) : (
          <>
            <Header onChange={() => setPicking(true)} onHistory={() => setView("history")} />
            {note === null ? null : (
              <p className="practice-next-note" data-part="next-note">
                <span className="practice-next-note-label">Your note from last time</span>
                <bdi>{note}</bdi>
              </p>
            )}
            <StatusLine />
            {message === null || messageField !== null ? null : (
              <p className="op-field-error" role="alert">
                {message}
              </p>
            )}
            <Stage />
            <HowToPlay />
            <Transport />
            <Picker open={picking} onClose={() => setPicking(false)} />
          </>
        )}
      </div>
    </SaidProvider>
  );
}

function Header({ onChange, onHistory }: { readonly onChange: () => void; readonly onHistory: () => void }): ReactNode {
  const title = usePractice((s) => s.drill.title);
  const minutes = usePractice((s) => s.log.todayMinutes);
  return (
    <header className="practice-head">
      <div className="practice-head-title">
        <p className="practice-caption">Practicing</p>
        <div className="practice-head-name">
          <Heading level={1} size={36}>
            <span data-part="drill-name">{title}</span>
          </Heading>
          <Button aria-haspopup="dialog" aria-label={`Change drill, now ${title}`} onClick={onChange}>
            Change
          </Button>
        </div>
      </div>
      <div className="practice-head-side">
        <Readout caption="Today" className="practice-today">
          <span data-part="today">{minutesWords(minutes)}</span>
        </Readout>
        <LinkButton data-part="history-link" onClick={onHistory}>
          History
        </LinkButton>
      </div>
    </header>
  );
}
