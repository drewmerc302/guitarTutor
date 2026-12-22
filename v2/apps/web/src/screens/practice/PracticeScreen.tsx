import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, LinkButton, Readout, useScale } from "../../design";
import { usePractice } from "../../session";
import { NeckSetup } from "../setup";
import { History } from "./History";
import { HowToPlay } from "./HowToPlay";
import { Picker } from "./Picker";
import { SaidProvider, StatusLine } from "./Status";
import { Stage } from "./Stage";
import { Transport } from "./Transport";
import { useWidth } from "./useWidth";
import { minutesWords } from "./words";
import "./practice.css";

export type View = "drill" | "history";

/** Pixels of the page in its own (before S) from which the settings column is two columns: 1400 of the window, less the sides of the page. */
const WIDE_AT = 1368;

/**
 * Practice (UX-04a, CX-04a, CX-09): one page. The drill's name as the title with Change beside it, the notes and bars,
 * today's minutes and History: one line; the neck and tab (or what the drill looks like); the settings (Labels, how to
 * play it); and the transport, one row pinned under all of it and the same for every drill. On a large window (S above
 * 1) the settings are a column beside the neck and tab. `opens` is for a test that wants the History first.
 */
export function PracticeScreen({ opens = "drill" }: { readonly opens?: View }): ReactNode {
  const [view, setView] = useState<View>(opens);
  const [picking, setPicking] = useState(false);
  const [page, pageWidth] = useWidth<HTMLDivElement>();
  const scale = useScale();
  const columns = scale > 1;
  const wide = columns && pageWidth / scale >= WIDE_AT;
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
  const necked = usePractice((s) => s.drill.kind === "scale" || s.drill.kind === "keys");
  const kind = usePractice((s) => s.drill.kind);
  return (
    <SaidProvider>
      <div ref={page} className="practice" data-screen="practice" data-view={view} data-drill={kind} {...(columns && view === "drill" ? { "data-columns": wide ? "wide" : "one" } : {})}>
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
          <div className="practice-stack">
            <div className="practice-top">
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
            </div>
            <div className="practice-play">
              <Stage />
            </div>
            <div className="practice-settings">
              {necked ? <NeckSetup /> : null}
              <HowToPlay />
            </div>
            <Transport />
            <Picker open={picking} onClose={() => setPicking(false)} />
          </div>
        )}
      </div>
    </SaidProvider>
  );
}

function Header({ onChange, onHistory }: { readonly onChange: () => void; readonly onHistory: () => void }): ReactNode {
  const title = usePractice((s) => s.drill.title);
  const minutes = usePractice((s) => s.log.todayMinutes);
  const summary = usePractice((s) => (s.drill.kind === "scale" ? s.exercise.summary : null));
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
        {summary === null ? null : <span className="practice-exercise-size">{`${String(summary.noteCount)} notes in ${String(summary.bars)} bar${summary.bars === 1 ? "" : "s"}`}</span>}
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
