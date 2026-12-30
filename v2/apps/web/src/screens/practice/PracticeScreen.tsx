import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading, LinkButton, Lists, Rail, useDensity } from "../../design";
import { useCommands, useExplore, usePractice, type PracticeState, type Topic } from "../../session";
import { safeText } from "../../design/text";
import { LensPicker, NeckMain, StatusProvider } from "../explore";
import { NeckSetup } from "../setup";
import { History } from "./History";
import { StrumHow } from "./HowToPlay";
import { Hub } from "./Hub";
import { NeckKey } from "./NeckKey";
import { HearIt } from "./HearIt";
import { DrillPicker } from "./Picker";
import { SaveHere } from "./SaveHere";
import { KeyName, Stage } from "./Stage";
import { SaidProvider, StatusLine } from "./Status";
import { TopicHead } from "./TopicHead";
import { Transport } from "./Transport";
import { useShort, useThin } from "./useWidth";
import "../explore/explore.css";
import "./practice.css";

export type View = "drill" | "history";

/**
 * Practice: a page all of it starts from, with a card for everything that can be practiced, and a page for each. On the
 * page of a scale, a chord, an arpeggio, triads or a set of intervals the rail on the left has the transport at its top
 * and the choices under it; the main column has the neck, and under it the tab of the drill that is made from what is on
 * the neck, and how to play it. Another key or scale is another drill at once. The others have a main column of their own.
 * `at` is the page in the address, `null` for the one all start from; left out, it is the page of the drill that is set
 * up. `opens` is for a test that wants the History first.
 */
export function PracticeScreen({ at, opens = "drill" }: { readonly at?: Topic | null; readonly opens?: View }): ReactNode {
  const now = usePractice((s) => s.topic);
  const topic = at === undefined ? now : at;
  return (
    <SaidProvider>
      {/* Outside the pages: what is said as one gives way to another is heard. */}
      <StatusLine />
      {topic === null ? <HubPage /> : <TopicPage key={topic} topic={topic} opens={opens} />}
    </SaidProvider>
  );
}

function HubPage(): ReactNode {
  return (
    <div className="practice-page" data-screen="practice" data-view="hub">
      <Hub />
    </div>
  );
}

function TopicPage({ topic, opens }: { readonly topic: Topic; readonly opens: View }): ReactNode {
  const [view, setView] = useState<View>(opens);
  const page = useRef<HTMLDivElement>(null);
  const was = useRef(opens);
  const { practice } = useCommands();
  // The page of cards may have been scrolled down to this one's.
  useLayoutEffect(() => void window.scrollTo(0, 0), [topic]);
  // Moving between the drill and History moves the focus with it: to the heading of the new view, and back to the link that was pressed.
  useEffect(() => {
    if (was.current === view) return;
    was.current = view;
    const el = page.current;
    if (el === null) return;
    if (view === "history") {
      const heading = el.querySelector("h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
    } else el.querySelector<HTMLElement>('[data-part="history-link"], [data-part="more"]')?.focus();
  }, [view]);
  return (
    <div ref={page} className="practice-page" data-screen="practice" data-topic={topic} data-view={view}>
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
        <DrillPage topic={topic} onHistory={() => {
            // Its Stop button stays behind.
            practice.stop();
            setView("history");
          }}
        />
      )}
    </div>
  );
}

function DrillPage({ topic, onHistory }: { readonly topic: Topic; readonly onHistory: () => void }): ReactNode {
  const { state, commands } = useExplore();
  const kind = usePractice((s) => s.drill.kind);
  // One note is always labeled by its name.
  const oneNote = usePractice((s) => s.keys.choice.thing.kind === "note");
  // The song that was left is on its way while the Library is still being read.
  const songOpen = usePractice((s) => s.topic === "songs" && s.strumming.progression?.song != null);
  const density = useDensity();
  const thin = useThin();
  // Leaving the page stops the lens that is heard; so does the session when another screen is entered.
  useEffect(() => () => commands.stopLens(), [commands]);
  // With no song open the page gives way to the songs (App.tsx).
  if (topic === "songs" && !songOpen) return null;
  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-drill={kind} data-chart={kind === "scale" && state.type === "chord" && state.chordView === "chart" ? "" : undefined} data-density={density} data-thin={thin ? "" : undefined}>
          <Rail label="Choose" className="explore-rail">
            <Lists on={thin}>
            <TopicHead topic={topic} />
            {kind === "scale" && state.type === "intervals" ? <HearIt state={state} commands={commands} /> : <Transport onHistory={onHistory} />}
            {kind === "scale" ? <LensPicker state={state} commands={commands} /> : <DrillPicker key={kind} kind={kind} />}
            {kind === "scale" && state.type === "chord" && state.chordView !== "chart" ? <StrumHow /> : null}
            {kind === "scale" || kind === "keys" ? <NeckSetup labels={kind === "scale" || !oneNote} /> : null}
            </Lists>
          </Rail>
          {kind === "scale" ? <NeckMain state={state} commands={commands} notes={<Notes said={state.message} />} /> : <DrillMain />}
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

/** The main column of a drill that is not made from the neck: its name, and what it looks like. */
function DrillMain(): ReactNode {
  const { title, kind } = usePractice((s) => s.drill);
  const song = usePractice((s) => (s.drill.kind === "strumming" ? songWords(s.strumming.progression) : null));
  const { practice } = useCommands();
  const short = useShort();
  return (
    <div className="explore-main practice" data-drill={kind}>
      <Notes />
      {/* A progression has its name with its chords. */}
      {kind === "strumming" && song === null ? null : <header className="practice-head">
        <div className="practice-head-title">
          <h2 className="explore-title" title={title}>
            <span data-part="drill-name">{title}</span>
            {song === null ? null : <span className="practice-from-sheet">{song}</span>}
          </h2>
          {song === null ? <SaveHere /> : <Button onClick={practice.closeSong}>All songs</Button>}
        </div>
        {kind === "keys" && short ? <KeyName /> : null}
        <NeckKey />
      </header>}
      <Stage />
    </div>
  );
}
