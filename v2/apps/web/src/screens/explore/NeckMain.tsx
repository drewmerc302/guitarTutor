import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useDensity, useScale } from "../../design";
import { useCommands, usePractice, usePracticeFrame, type ExploreCommands, type ExploreState } from "../../session";
import { DrillTab } from "../practice/ExerciseNeck";
import { ScaleHow } from "../practice/HowToPlay";
import { PatternGrid } from "../practice/PatternGrid";
import { InfoRow, Toolbar } from "./DetailStrip";
import { ExploreChart } from "./ExploreChart";
import { ExploreNeck } from "./ExploreNeck";
import { IntervalBoxes, Shapes, TriadBoxes } from "./Shapes";
import { frameFrets, frameSize, PAGE_FRETS, pageOf, SHORT_WINDOW, tightness, type Page } from "./size";
import { useWidth } from "./useMeasure";

/** What a refused copy gave instead, so that it goes when the lens changes. */
interface Said {
  text: string;
  title: string;
}

/** What the main column was wide before it was measured: the window less the rail and the margins, at 1180 px. */
const FIRST_WIDTH = 916;
/** Pixels of main column under which the toolbar and the info row each take two rows (DX-05). */
const TWO_ROWS_UNDER = 1250;
/** The toolbar alone keeps two rows up to this width: under it the five systems of a pentatonic do not fit in one. */
const TWO_TOOL_ROWS_UNDER = 1440;
/** On touch the toolbar keeps two rows up to this width: its controls are larger (DX-02). */
const TWO_ROWS_UNDER_TOUCH = 1700;

/**
 * How many rows the toolbar over the neck and the info row under it are given: a number set by the width of the main
 * column and the density alone, never by what a lens puts in them, so that the neck between them has one box in every
 * mode (DX-06).
 */
export function rowsFor(across: number, touch: boolean): { top: number; below: number } {
  // `across` is the width in the text in use: pixels at a 16 px root font.
  if (touch) return { top: across < TWO_ROWS_UNDER_TOUCH ? 2 : 1, below: 2 };
  return { top: across < TWO_TOOL_ROWS_UNDER ? 2 : 1, below: 2 };
}

/** Windows lower than this have the tab trimmed to what its notes need. */
const LOW_WINDOW = 860;

interface NeckMainProps {
  state: ExploreState;
  commands: ExploreCommands;
  /** What stands over the toolbar when there is something to say: the note from last time, a refusal. */
  notes: ReactNode;
}

/**
 * The main column with a neck: the toolbar over it (the lens in words, what can be done with it, where on the neck it
 * is), the neck, the info row under it, and then the drill made from the same lens: its tab and how to play it. A chord and
 * triads have the boxes of their shapes in place of the tab: they are held, not run through. A chord has its strumming
 * pattern over them, in every window: the boxes and then the neck give up the room for it.
 *
 * The neck has one box for every mode at a given window (DX-06): the whole neck where a fret can be 44 px wide on
 * average, else frets 0 to 12 or 12 to 24 with a pager. It stays where it is while the drill plays.
 */
export function NeckMain({ state, commands, notes }: NeckMainProps): ReactNode {
  const { practice } = useCommands();
  const scale = useScale();
  const density = useDensity();
  const touch = density === "touch";
  const [link, setLink] = useState<Said | null>(null);

  // Saving and copying are announced by the shell, once; what is left here is the link a browser would not copy.
  const copy = (): void => {
    const title = state.title;
    void practice.copyLink().then((r) => {
      if (r.ok) setLink(null);
      else if (r.link !== undefined) setLink({ text: r.link, title });
    });
  };

  // The lens chart: a long page of boxes in place of the neck.
  const charted = state.type === "chord" && state.chordView === "chart";
  const shownLink = link !== null && link.title === state.title ? link.text : null;

  // The width of the main column, which the toolbar spans: it sets the rows over and under the neck and the frets of its frame.
  const bar = useRef<HTMLDivElement>(null);
  const across = useWidth(bar, FIRST_WIDTH);
  // The rows are chosen by the column's width in the reader's text (its width in rem, as at 16 px), so that large text takes two rows and does not spill over the neck (a11y gate finding 1).
  const [text, setText] = useState(1);
  const inText = across / text;
  const rows = rowsFor(inText, touch);
  const folded = touch && inText < TWO_ROWS_UNDER;

  // The frame: the whole neck, or a page of 12 frets (DX-06). The session knows no pixels; it is told how many frets there is room for.
  const horizontal = state.neck.orientation === "horizontal";
  const frets = frameFrets(across);
  const paged = horizontal && frets === PAGE_FRETS;
  useEffect(() => {
    commands.setRoom(horizontal ? frets : 0);
  }, [commands, horizontal, frets]);
  const { loFret, hiFret } = state.neck.frets;
  const page: Page | null = paged ? pageOf(loFret, hiFret) : null;
  // A position or a lens that frames other frets is shown on the page it is on.
  useLayoutEffect(() => {
    if (page !== null && !charted && loFret !== page && hiFret - loFret === PAGE_FRETS) commands.dragViewport(page);
  }, [commands, page, charted, loFret, hiFret]);

  // Triads go up the neck: the page turns to the one the triad that sounds is on, and its switch with it.
  const triads = state.triads !== null;
  const turnTo = usePracticeFrame((f) => {
    if (page === null || !triads || f === null) return null;
    const frets = f.markers.filter((m) => m.kind === "active").map((m) => m.fret);
    if (frets.every((x) => x >= loFret && x <= hiFret)) return null;
    return pageOf(Math.min(...frets), Math.max(...frets));
  });
  useLayoutEffect(() => {
    if (turnTo !== null) commands.dragViewport(turnTo);
  }, [commands, turnTo]);

  const tight = tightness({ across: inText, paged: page !== null && !charted, oneRow: rows.top === 1, folded, touch, threeNps: state.position.systems.some((s) => s.value === "3nps"), diagonal: state.position.systems.some((s) => s.value === "diagonal") });

  // The height left for the neck, in the pixels of S = 1: the window under the neck's top, less the info row's rows and the foot of the page.
  const neckHost = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number>(0);
  const [low, setLow] = useState(() => typeof window !== "undefined" && window.innerHeight < LOW_WINDOW);
  useLayoutEffect(() => {
    const measure = (): void => {
      const font = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      setText((was) => (was === font ? was : font));
      const el = main.current;
      const neck = neckHost.current;
      if (el === null || neck === null) return;
      const style = getComputedStyle(el);
      // Everything under the neck: the info row, the tab and how to play it.
      const under = [...el.children].slice([...el.children].findIndex((c) => c.contains(neck)) + 1) as HTMLElement[];
      // What fills the room that is left (the shapes of a chord) counts as the least it needs, or the neck and it would each wait for the other.
      const tall = (c: HTMLElement): number => (c.dataset.fills === undefined ? c.offsetHeight : parseFloat(getComputedStyle(c).minHeight) || 0);
      const below = under.reduce((sum, c) => sum + tall(c), 0) + under.length * (parseFloat(style.rowGap) || 0) + (parseFloat(style.paddingBottom) || 0);
      setLow(window.innerHeight < LOW_WINDOW);
      const top = neck.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(0, Math.floor((window.innerHeight - top - below) / scale));
      setRoom((was) => (was === next ? was : next));
    };
    measure();
    window.addEventListener("resize", measure);
    // The rows over and under the neck change height with the density and the text size, which no render announces.
    const watch = new ResizeObserver(measure);
    for (const el of [bar.current, ...(main.current?.children ?? []), main.current?.querySelector(".explore-title")]) if (el !== null && el !== undefined) watch.observe(el);
    return () => {
      window.removeEventListener("resize", measure);
      watch.disconnect();
    };
  });
  const neckWidth = Math.max(1, Math.floor(across / scale));
  const short = typeof window !== "undefined" && window.innerHeight < SHORT_WINDOW;
  const size = frameSize(state.neck, neckWidth, room, short);

  const style = { "--explore-top-rows": rows.top, "--explore-info-rows": rows.below } as CSSProperties;
  // Where the page is longer than the window (a phone on its side) Start brings the neck into view.
  const playing = usePractice((s) => s.playing === "scale");
  useEffect(() => {
    const at = neckHost.current?.getBoundingClientRect();
    if (playing && at !== undefined && (at.top < 0 || at.bottom > window.innerHeight)) neckHost.current?.scrollIntoView({ block: "start" });
  }, [playing]);
  // A chord, triads and an interval have boxes and not a tab, and so none of what a run of single notes is set up with.
  const boxed = state.type === "chord" || state.type === "triads" || state.type === "intervals";
  const strummed = state.type === "chord" && !charted && !state.designer.active;
  return (
    <div className="explore-main" ref={main} style={style} data-top-rows={rows.top} data-info-rows={rows.below} data-boxed={boxed && (!low || strummed || state.type === "intervals") ? "" : undefined}>
      {notes}
      <div className="explore-bar-host" ref={bar}>
        <Toolbar state={state} commands={commands} onCopy={copy} folded={folded} tight={tight} page={page} onPage={(p) => commands.dragViewport(p)} />
      </div>
      {charted ? <ExploreChart state={state} commands={commands} /> : <ExploreNeck state={state} commands={commands} host={neckHost} across={neckWidth} size={size} paged={paged} />}
      <InfoRow state={state} commands={commands} link={shownLink} short={short} folded={folded} />
      {strummed ? <PatternGrid low short={(state.lowestNote?.groups ?? null) !== null} /> : null}
      {charted ? null : state.type === "chord" ? <Shapes state={state} commands={commands} low={low} /> : state.triads !== null ? <TriadBoxes triads={state.triads} commands={commands} low={low} /> : state.type === "intervals" ? <IntervalBoxes intervals={state.intervals} commands={commands} low={low} /> : <DrillTab across={across} trimmed={low} />}
      {boxed ? null : <ScaleHow />}
    </div>
  );
}
