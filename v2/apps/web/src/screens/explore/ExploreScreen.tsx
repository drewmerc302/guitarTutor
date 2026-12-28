import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useDensity, useScale } from "../../design";
import { useExplore, type LensChoice, type LensType } from "../../session";
import { InfoRow, Toolbar } from "./DetailStrip";
import { ExploreChart } from "./ExploreChart";
import { ExploreNeck } from "./ExploreNeck";
import { LensRail } from "./LensRail";
import { frameFrets, frameSize, PAGE_FRETS, pageOf, SHORT_WINDOW, tightness, type Page } from "./size";
import { StatusProvider } from "./Status";
import { useWidth } from "./useMeasure";
import "./explore.css";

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
  return { top: across < TWO_TOOL_ROWS_UNDER ? 2 : 1, below: across < TWO_ROWS_UNDER ? 2 : 1 };
}

/**
 * Explore: look at a scale, chord, arpeggio, triads or a set of intervals on the neck, hear it, keep it, or practice it.
 * The neck here is a keyboard grid (04 section 8).
 *
 * The rail on the left holds the choices; the main column has one toolbar row over the neck (the lens in words and
 * what can be done with it), the neck, and one info row under it (the key to the markers and the lens in words), each
 * two rows on a narrow column (DX-05). The neck has one box for every mode at a given window (DX-06): the whole neck
 * where a fret can be 44 px wide on average, else frets 0 to 12 or 12 to 24 with a pager. Content starts right under
 * the top bar.
 */
export function ExploreScreen(): ReactNode {
  const { state, commands } = useExplore();
  const scale = useScale();
  const density = useDensity();
  const touch = density === "touch";
  // Each kind of lens comes back as it was left.
  const left = useRef<Partial<Record<LensType, LensChoice>>>({});
  useEffect(() => {
    left.current[state.type] = state.choice;
  }, [state.type, state.choice]);
  const [link, setLink] = useState<Said | null>(null);

  // Leaving the screen stops the lens that is heard; so does the session when another screen is entered.
  useEffect(() => () => commands.stopLens(), [commands]);

  const first = (type: LensType): LensChoice => {
    switch (type) {
      case "scale": {
        const scale = state.picker.scales[0];
        return scale === undefined ? { type: "scale", scale: "minor-pentatonic" } : { type: "scale", scale: scale.id };
      }
      case "intervals":
        return { type, degrees: ["1", "3", "5"] };
      default:
        return { type, quality: "maj" };
    }
  };

  // Saving and copying are announced by the shell, once; what is left here is the link a browser would not copy.
  const copy = (): void => {
    const title = state.title;
    void commands.copyLink().then((r) => {
      if (r.ok) setLink(null);
      else if (r.link !== undefined) setLink({ text: r.link, title });
    });
  };

  // The lens chart: a long page of boxes in place of the neck.
  const charted = state.type === "chord" && state.chordView === "chart";
  const onType = (type: LensType): void => void commands.setLens(left.current[type] ?? first(type));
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

  const tight = tightness({ across: inText, paged: page !== null && !charted, oneRow: rows.top === 1, folded, touch, overlay: state.overlay !== null, threeNps: state.position.systems.some((s) => s.value === "3nps"), diagonal: state.position.systems.some((s) => s.value === "diagonal") });

  // The height left for the neck, in the pixels of S = 1: the window under the neck's top, less the info row's rows and the foot of the page.
  const neckHost = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number>(0);
  useLayoutEffect(() => {
    const measure = (): void => {
      const font = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      setText((was) => (was === font ? was : font));
      const el = main.current;
      const neck = neckHost.current;
      const info = el?.querySelector(".explore-info");
      if (el === null || neck === null || info === null || info === undefined) return;
      const style = getComputedStyle(el);
      const below = parseFloat(getComputedStyle(info).minHeight) + (parseFloat(style.rowGap) || 0) + (parseFloat(style.paddingBottom) || 0);
      const top = neck.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(0, Math.floor((window.innerHeight - top - below) / scale));
      setRoom((was) => (was === next ? was : next));
    };
    measure();
    window.addEventListener("resize", measure);
    // The rows over and under the neck change height with the density and the text size, which no render announces.
    const watch = new ResizeObserver(measure);
    for (const el of [bar.current, main.current?.querySelector(".explore-info"), main.current?.querySelector(".explore-title")]) if (el !== null && el !== undefined) watch.observe(el);
    return () => {
      window.removeEventListener("resize", measure);
      watch.disconnect();
    };
  });
  const neckWidth = Math.max(1, Math.floor(across / scale));
  const short = typeof window !== "undefined" && window.innerHeight < SHORT_WINDOW;
  const size = frameSize(state.neck, neckWidth, room, short);

  const style = { "--explore-top-rows": rows.top, "--explore-info-rows": rows.below } as CSSProperties;
  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-chart={charted ? "" : undefined} data-density={density}>
          <h1 className="explore-h1">Explore</h1>
          <LensRail state={state} commands={commands} onType={onType} />
          <div className="explore-main" ref={main} style={style} data-top-rows={rows.top} data-info-rows={rows.below}>
            <div className="explore-bar-host" ref={bar}>
              <Toolbar state={state} commands={commands} onCopy={copy} folded={folded} tight={tight} page={page} onPage={(p) => commands.dragViewport(p)} />
            </div>
            {charted ? <ExploreChart state={state} commands={commands} /> : <ExploreNeck state={state} commands={commands} host={neckHost} across={neckWidth} size={size} paged={paged} />}
            <InfoRow state={state} commands={commands} link={shownLink} short={short} folded={folded} />
          </div>
        </div>
      </div>
    </StatusProvider>
  );
}
