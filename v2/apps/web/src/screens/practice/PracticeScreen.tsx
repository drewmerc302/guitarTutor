import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { Lists, Rail, useDensity } from "../../design";
import { useExplore, usePractice, type Topic } from "../../session";
import { LensPicker, NeckMain, StatusProvider } from "../explore";
import { NeckSetup } from "../setup";
import { StrumHow } from "./HowToPlay";
import { Hub } from "./Hub";
import { NeckKey } from "./NeckKey";
import { Notes } from "./Notes";
import { HearIt } from "./HearIt";
import { DrillPicker } from "./Picker";
import { SaveHere, useGivenName } from "./SaveHere";
import { KeyName, Stage } from "./Stage";
import { SongPage } from "./SongPage";
import { SaidProvider, StatusLine } from "./Status";
import { TopicHead } from "./TopicHead";
import { Transport } from "./Transport";
import { useShort, useThin } from "./useWidth";
import "../explore/explore.css";
import "./practice.css";

/**
 * Practice: a page all of it starts from, with a card for everything that can be practiced, and a page for each. On the
 * page of a scale, a chord, an arpeggio, triads or a set of intervals the rail on the left has the transport at its top
 * and the choices under it; the main column has the neck, and under it the tab of the drill that is made from what is on
 * the neck, and how to play it. Another key or scale is another drill at once. The others have a main column of their own.
 * `at` is the page in the address, `null` for the one all start from; left out, it is the page of the drill that is set
 * up.
 */
export function PracticeScreen({ at }: { readonly at?: Topic | null }): ReactNode {
  const now = usePractice((s) => s.topic);
  const topic = at === undefined ? now : at;
  return (
    <SaidProvider>
      {/* Outside the pages: what is said as one gives way to another is heard. */}
      <StatusLine />
      {topic === null ? <HubPage /> : <TopicPage key={topic} topic={topic} />}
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

function TopicPage({ topic }: { readonly topic: Topic }): ReactNode {
  // The page of cards may have been scrolled down to this one's.
  useLayoutEffect(() => void window.scrollTo(0, 0), [topic]);
  return (
    <div className="practice-page" data-screen="practice" data-topic={topic} data-view="drill">
      <DrillPage topic={topic} />
    </div>
  );
}

function DrillPage({ topic }: { readonly topic: Topic }): ReactNode {
  const { state, commands } = useExplore();
  const kind = usePractice((s) => s.drill.kind);
  // One note is always labeled by its name.
  const oneNote = usePractice((s) => s.keys.choice.thing.kind === "note");
  // The song that was left is on its way while the Library is still being read.
  const progression = usePractice((s) => s.strumming.progression);
  const songOpen = usePractice((s) => s.topic === "songs");
  const density = useDensity();
  const thin = useThin();
  // Leaving the page stops the lens that is heard; so does the session when another screen is entered.
  useEffect(() => () => commands.stopLens(), [commands]);
  // With no song open the page gives way to the songs (App.tsx).
  if (topic === "songs") return songOpen && progression.song !== null ? <SongPage key={progression.song.id} progression={progression} song={progression.song} /> : null;
  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-drill={kind} data-chart={kind === "scale" && state.type === "chord" && state.chordView === "chart" ? "" : undefined} data-density={density} data-thin={thin ? "" : undefined}>
          <Rail label="Choose" className="explore-rail">
            <Lists on={thin}>
            <TopicHead topic={topic} />
            {kind === "scale" && state.type === "intervals" ? <HearIt state={state} commands={commands} /> : <Transport />}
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

/** The main column of a drill that is not made from the neck: its name, and what it looks like. */
function DrillMain(): ReactNode {
  const { title, kind } = usePractice((s) => s.drill);
  const short = useShort();
  const name = useGivenName();
  return (
    <div className="explore-main practice" data-drill={kind}>
      <Notes />
      {/* A progression has its name with its chords. */}
      {kind === "strumming" ? null : <header className="practice-head">
        <div className="practice-head-title">
          <h2 className="explore-title" title={name ?? title}>
            <span data-part="drill-name">{name ?? title}</span>
          </h2>
          {name === null ? null : <p className="practice-what">{title}</p>}
          <SaveHere />
        </div>
        {kind === "keys" && short ? <KeyName short /> : null}
        <NeckKey />
      </header>}
      <Stage />
    </div>
  );
}
