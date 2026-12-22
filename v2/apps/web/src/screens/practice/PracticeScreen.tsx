import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, LinkButton, Rail, Readout } from "../../design";
import { usePractice } from "../../session";
import { NeckSetup } from "../setup";
import { History } from "./History";
import { HowToPlay } from "./HowToPlay";
import { Picker } from "./Picker";
import { SaidProvider, StatusLine } from "./Status";
import { KeyName, Stage } from "./Stage";
import { Transport } from "./Transport";
import { useShort, useWidth, useWindowWidth } from "./useWidth";
import { minutesWords } from "./words";
import "./practice.css";

export type View = "drill" | "history";

/**
 * The width of the window, in pixels at a 16 px root, from which the settings are a rail beside the music (DX-08);
 * under it the rail folds away and they are under the neck and the tab, so that the iPads keep the neck's room. The
 * chrome does not grow with S (DX-01), so S has no say in it; enlarged text, which makes the rail wider, does.
 */
export const RAIL_AT = 1250;

/** Whether the window has the room for the rail: its width in rem against `RAIL_AT`. */
function useRailed(): boolean {
  const width = useWindowWidth();
  const font = typeof document === "undefined" ? 16 : Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return (width * 16) / font >= RAIL_AT;
}

/**
 * Practice (UX-04a, CX-04a, DX-08): one page. The drill's name as the title with Change beside it, the notes and bars,
 * today's minutes and History: one line; the neck and tab (or what the drill looks like); the settings (Labels, how to
 * play it); and the transport, one row under all of it and the same for every drill. From `RAIL_AT` wide the settings
 * and Open in Play are a rail on the left and the page is the window's height, the transport at its bottom; under it
 * the settings are under the neck and the tab and the transport is pinned to the bottom of the window. Content starts
 * right under the top bar. `opens` is for a test that wants the History first.
 */
export function PracticeScreen({ opens = "drill" }: { readonly opens?: View }): ReactNode {
  const [view, setView] = useState<View>(opens);
  const [picking, setPicking] = useState(false);
  const [page] = useWidth<HTMLDivElement>();
  const railed = useRailed() && view === "drill";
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
      <div ref={page} className="practice" data-screen="practice" data-view={view} data-drill={kind} {...(railed ? { "data-rail": "" } : {})}>
        {view === "history" ? (
          <>
            <div className="practice-head">
              <div className="practice-head-title">
                <p className="practice-caption">Practicing</p>
                <Heading level={1} size={24}>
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
              <Stage accents={railed} />
            </div>
            {/* One order of the page in both layouts: the head, the music, the settings, the transport; the rail is put on the left by the stylesheet. */}
            {railed ? (
              <Rail label="Drill settings" className="practice-rail practice-settings">
                {necked ? <NeckSetup /> : null}
                <HowToPlay rail />
              </Rail>
            ) : (
              <div className="practice-settings">
                {necked ? <NeckSetup /> : null}
                <HowToPlay />
              </div>
            )}
            <Transport openInPlay={!railed} />
            <Picker open={picking} onClose={() => setPicking(false)} />
          </div>
        )}
      </div>
    </SaidProvider>
  );
}

function Header({ onChange, onHistory }: { readonly onChange: () => void; readonly onHistory: () => void }): ReactNode {
  const title = usePractice((s) => s.drill.title);
  const keys = usePractice((s) => s.drill.kind === "keys");
  const short = useShort();
  const minutes = usePractice((s) => s.log.todayMinutes);
  const summary = usePractice((s) => (s.drill.kind === "scale" ? s.exercise.summary : null));
  // Whether the title is cut to the line (it is only on a short window): then its whole name is there to see on hover and on focus.
  const name = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const h1 = name.current?.querySelector("h1");
    if (h1 === null || h1 === undefined) return;
    const read = (): void => setCut(short && h1.scrollWidth > h1.clientWidth + 1);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(read);
    watcher.observe(h1);
    return () => watcher.disconnect();
  }, [title, short]);
  return (
    <header className="practice-head">
      <div className="practice-head-title">
        <p className="practice-caption">Practicing</p>
        <div className="practice-head-name" ref={name}>
          <Heading level={1} size={24}>
            <span data-part="drill-name">{title}</span>
          </Heading>
          <Button aria-haspopup="dialog" aria-label={`Change drill, now ${title}`} onClick={onChange}>
            Change
          </Button>
          {/* On a short window the title is cut to one line: its whole name shows on hover and on focus here (a screen reader has it from the button). */}
          {cut ? (
            <span className="practice-head-full" aria-hidden="true">
              {title}
            </span>
          ) : null}
        </div>
      </div>
      {keys && short ? <KeyName /> : null}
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
