import { useEffect, useRef, useState, type ReactNode } from "react";
import { Heading, LinkButton, Rail, useDensity } from "../../design";
import { useCommands, useExplore, usePractice, type ExploreState, type LensChoice, type LensType, type PracticeState } from "../../session";
import { safeText } from "../../design/text";
import { LensPicker, NeckMain, ShowChoice, StatusProvider, type Shown } from "../explore";
import { NeckSetup } from "../setup";
import { History } from "./History";
import { NeckKey } from "./NeckKey";
import { DrillPicker } from "./Picker";
import { KeyName, Stage } from "./Stage";
import { SaidProvider, StatusLine } from "./Status";
import { Transport } from "./Transport";
import { useShort } from "./useWidth";
import "../explore/explore.css";
import "./practice.css";

export type View = "drill" | "history";

/** The lens a kind opens on before it has been chosen once. */
function firstOf(type: LensType, state: ExploreState): LensChoice {
  switch (type) {
    case "scale":
      return { type, scale: state.picker.scales[0]?.id ?? "minor-pentatonic" };
    case "intervals":
      return { type, degrees: ["1", "3", "5"] };
    default:
      return { type, quality: "maj" };
  }
}

/**
 * Practice: one page to look at a scale, a chord, an arpeggio, triads or a set of intervals on the neck and to drill
 * it. The rail on the left holds the choices; the main column has the neck, and under it the tab of the drill that is
 * made from what is on the neck, how to play it, and the transport. Another key or scale is another drill at once.
 * Strumming, the twelve keys and the click are chosen in the same place and have a main column of their own.
 * `opens` is for a test that wants the History first.
 */
export function PracticeScreen({ opens = "drill" }: { readonly opens?: View }): ReactNode {
  const [view, setView] = useState<View>(opens);
  const page = useRef<HTMLDivElement>(null);
  const was = useRef(opens);
  // Moving between the drill and History moves the focus with it: to the heading of the new view, and back to the link that was pressed.
  useEffect(() => {
    if (was.current === view) return;
    was.current = view;
    const at = page.current;
    if (at === null) return;
    if (view === "history") {
      const heading = at.querySelector("h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
    } else at.querySelector<HTMLElement>('[data-part="history-link"], [data-part="more"]')?.focus();
  }, [view]);
  return (
    <SaidProvider>
      <div ref={page} className="practice-page" data-screen="practice" data-view={view}>
        <StatusLine />
        {view === "history" ? (
          <div className="practice">
            <div className="practice-head">
              <div className="practice-head-title">
                <p className="practice-caption">Practice</p>
                <Heading level={1} size={24}>
                  History
                </Heading>
              </div>
              <div className="practice-head-side">
                <LinkButton onClick={() => setView("drill")}>Back to the drill</LinkButton>
              </div>
            </div>
            <History onStart={() => setView("drill")} />
          </div>
        ) : (
          <DrillPage onHistory={() => setView("history")} />
        )}
      </div>
    </SaidProvider>
  );
}

function DrillPage({ onHistory }: { readonly onHistory: () => void }): ReactNode {
  const { state, commands } = useExplore();
  const { practice } = useCommands();
  const kind = usePractice((s) => s.drill.kind);
  const strummed = usePractice((s) => s.strumming.what);
  const density = useDensity();
  // Each kind of lens comes back as it was left.
  const left = useRef<Partial<Record<LensType, LensChoice>>>({});
  useEffect(() => {
    left.current[state.type] = state.choice;
  }, [state.type, state.choice]);
  // Leaving the page stops the lens that is heard; so does the session when another screen is entered.
  useEffect(() => () => commands.stopLens(), [commands]);
  const show = (shown: Shown): void => {
    if (shown === "strumming" || shown === "progression") {
      practice.setStrumWhat(shown === "strumming" ? "chord" : "progression");
      if (kind !== "strumming") practice.changeDrill("strumming");
      return;
    }
    if (shown === "keys" || shown === "click") {
      if (shown !== kind) practice.changeDrill(shown);
      return;
    }
    if (kind !== "scale") practice.changeDrill("scale");
    if (shown !== state.type) commands.setLens(left.current[shown] ?? firstOf(shown, state));
  };
  const bar = (how: boolean): ReactNode => <Transport how={how} onHistory={onHistory} />;
  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-drill={kind} data-chart={kind === "scale" && state.type === "chord" && state.chordView === "chart" ? "" : undefined} data-density={density}>
          <h1 className="explore-h1">Practice</h1>
          <Rail label="Choose" className="explore-rail">
            <ShowChoice value={kind === "scale" ? state.type : kind === "strumming" && strummed === "progression" ? "progression" : kind} onShow={show} />
            {kind === "scale" ? <LensPicker state={state} commands={commands} /> : <DrillPicker key={kind} kind={kind} />}
            {kind === "scale" || kind === "keys" ? <NeckSetup /> : null}
          </Rail>
          {kind === "scale" ? <NeckMain state={state} commands={commands} notes={<Notes said={state.message} />} bar={bar} /> : <DrillMain bar={bar(false)} />}
        </div>
      </div>
    </StatusProvider>
  );
}

/** The note from last time, and why the last thing asked for was refused. `said` is what the page says elsewhere already. */
function Notes({ said = null }: { readonly said?: string | null }): ReactNode {
  const message = usePractice((s) => (s.messageField === null ? s.message : null));
  const note = usePractice((s) => s.log.nextNote);
  return (
    <>
      {note === null ? null : (
        <p className="practice-next-note" data-part="next-note">
          <span className="practice-next-note-label">Your note from last time</span>
          <bdi>{note}</bdi>
        </p>
      )}
      {message === null || message === said ? null : (
        <p className="op-field-error" role="alert">
          {message}
        </p>
      )}
    </>
  );
}

/** What is said of a song after its title: whose it is, the key its chords are in, and the capo its sheet asks for. */
function songWords(progression: PracticeState["strumming"]["progression"]): string | null {
  if (progression === null || progression.song === null) return null;
  const { artist, capo } = progression.song;
  return [...(artist === null ? [] : [safeText(artist, 60)]), progression.keyLabel, ...(capo === 0 ? [] : [`capo ${String(capo)}`])].join(", ");
}

/** The main column of a drill that is not made from the neck: its name, what it looks like, and the transport. */
function DrillMain({ bar }: { readonly bar: ReactNode }): ReactNode {
  const { title, kind } = usePractice((s) => s.drill);
  const song = usePractice((s) => (s.drill.kind === "strumming" ? songWords(s.strumming.progression) : null));
  const short = useShort();
  return (
    <div className="explore-main practice" data-drill={kind}>
      <Notes />
      <header className="practice-head">
        <div className="practice-head-title">
          <h2 className="explore-title" title={title}>
            <span data-part="drill-name">{title}</span>
            {song === null ? null : <span className="practice-from-sheet">{song}</span>}
          </h2>
        </div>
        {kind === "keys" && short ? <KeyName /> : null}
        <NeckKey />
      </header>
      <Stage />
      {bar}
    </div>
  );
}
