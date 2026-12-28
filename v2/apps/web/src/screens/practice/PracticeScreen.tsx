import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Heading, LinkButton, Readout } from "../../design";
import { usePractice } from "../../session";
import { NeckSetup } from "../setup";
import { History } from "./History";
import { HowToPlay } from "./HowToPlay";
import { NeckKey } from "./NeckKey";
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

/** The same control drawn afresh: the one with its part, else its name, else its words. */
function likeOf(page: HTMLElement, gone: Element): HTMLElement | null {
  const part = gone.getAttribute("data-part");
  if (part !== null) return page.querySelector<HTMLElement>(`[data-part="${CSS.escape(part)}"]`);
  const label = gone.getAttribute("aria-label");
  if (label !== null) return page.querySelector<HTMLElement>(`${gone.tagName}[aria-label="${CSS.escape(label)}"]`);
  const words = gone.textContent?.trim() ?? "";
  if (words === "") return null;
  return [...page.querySelectorAll<HTMLElement>(gone.tagName)].find((el) => el.textContent?.trim() === words) ?? null;
}

/**
 * Crossing the rail's width moves the head, the music and Open in Play to their places on the other side of it (the
 * settings stay put), and a control drawn afresh there has not the focus the old one had (a11y-dense-d3 1). The focus
 * is read as the page is drawn for the new width, before the change; after it, if it was in the page and is lost, it
 * goes back to that control, or to the one that stands for it now.
 */
function useFocusAcross(railed: boolean, page: RefObject<HTMLElement | null>): void {
  const [crossing, setCrossing] = useState<{ readonly railed: boolean; readonly from: Element | null }>({ railed, from: null });
  if (crossing.railed !== railed) {
    const from = typeof document === "undefined" ? null : document.activeElement;
    setCrossing({ railed, from: from !== null && page.current?.contains(from) === true ? from : null });
  }
  useLayoutEffect(() => {
    const { from } = crossing;
    const at = page.current;
    if (from === null || at === null || document.activeElement === from) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost) return;
    const to = from.isConnected ? (from as HTMLElement) : likeOf(at, from);
    to?.focus({ preventScroll: true });
  }, [crossing, page]);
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
  useFocusAcross(railed, page);
  const top = (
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
  );
  const play = (
    <div className="practice-play">
      <Stage accents={railed} />
    </div>
  );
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
            {/*
             * The page is read in the order it is seen: beside the rail, the rail first, then the head, the music and
             * the bar; folded, the head, the music, the settings and the bar. The settings stay in their place in both,
             * one element (the rail's, DX-08) whose class changes, so that crossing the rail's width never draws them
             * afresh: what has the focus keeps it and an open sheet stays open. The head and the music move round them.
             */}
            {railed ? null : top}
            {railed ? null : play}
            <aside className={railed ? "op-rail practice-rail practice-settings" : "practice-settings"} aria-label="Drill settings">
              {necked ? <NeckSetup /> : null}
              <HowToPlay rail={railed} />
            </aside>
            {railed ? top : null}
            {railed ? play : null}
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
      <NeckKey />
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
