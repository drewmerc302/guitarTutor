import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useExplore, useShell, type LensChoice, type LensType } from "../../session";
import { useScale } from "../../design";
import { Band } from "./Band";
import { FactsStrip, ResultStrip } from "./DetailStrip";
import { ExploreChart } from "./ExploreChart";
import { ExploreNeck } from "./ExploreNeck";
import { LensRail, ShowChoice } from "./LensRail";
import { StatusProvider } from "./Status";
import "./explore.css";

/** What a refused copy gave instead, so that it goes when the lens changes. */
interface Said {
  text: string;
  title: string;
}

/** Pixels of the window, at the UI scale 1, kept under the neck's own part of the page: the foot of the page and the gap before what follows. */
const FOOT = 12;
/** Under this many pixels of window height Show is a list in the panel and not a row across the top (the style sheet), and the result is read right after the neck. */
const SHORT_PX = 420;
/** From this many px of room after the UI scale and the text size the result is beside the neck and not under it. */
const WIDE_PX = 1400;

/**
 * Explore: look at a scale, chord, arpeggio, triads or a set of intervals on the
 * neck, hear it, keep it, or practice it. The key, tuning and capo are set in the
 * context bar; the neck here is a keyboard grid (04 section 8).
 *
 * Show is a row across the top; under it the panel (key, types, overlay, labels) is on the left and the neck on the
 * right, with the result's title and actions directly under the neck, or in a column beside it on a wide window
 * (CX-01a, CX-02, CX-09). One layout at every size: the style sheet moves the parts by the width the screen has.
 */
export function ExploreScreen(): ReactNode {
  const { state, commands } = useExplore();
  const scale = useScale();
  // Under about 420 px tall Show goes back to a list in the panel (CX-01a).
  // 1400 px of room after scaling (the window's width over the UI scale and the text size, which is what a rem is) and up: the result stands in a
  // column beside the neck (CX-02, J78). Narrower, it is under a neck that has the whole width.
  const across = useShell((s) => s.window.width);
  const rootFont = typeof document !== "undefined" ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16;
  const wide = across >= WIDE_PX * (rootFont / 16);
  // The result comes straight after the neck, before its key and buttons, where it is drawn there (DOM order is reading order).
  const short = useShell((s) => s.window.height < SHORT_PX);
  // Each kind of lens comes back as it was left.
  const left = useRef<Partial<Record<LensType, LensChoice>>>({});
  useEffect(() => {
    left.current[state.type] = state.choice;
  }, [state.type, state.choice]);
  const [link, setLink] = useState<Said | null>(null);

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

  // The height of the window the neck may have: what is left of it after everything else that is on the first screen (CX-03), in the pixels of S = 1.
  const main = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | undefined>(undefined);
  // What is left of the window's height after the screen is split evenly above and below it (CX-09); 0 where the screen fills the window.
  const root = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const measure = (): void => {
      const all = root.current?.getBoundingClientRect();
      if (all !== undefined) {
        const spare = window.innerHeight - (all.top + window.scrollY - lift) - all.height - FOOT * scale;
        const half = Math.max(0, Math.floor(spare / 2));
        setLift((was) => (was === half ? was : half));
      }
      const el = main.current;
      const neck = el?.querySelector(".explore-neck");
      if (el === null || neck === null || neck === undefined) {
        setRoom((was) => (was === undefined ? was : undefined));
        return;
      }
      const drawn = neck.getBoundingClientRect();
      // Above the neck: the bar, Show, whatever the page has scrolled. Under it: its key and buttons, and the result where it stands under the neck and not beside it.
      const above = drawn.top + window.scrollY - lift;
      let end = drawn.bottom;
      for (const part of el.querySelectorAll(".explore-under, .explore-result")) {
        const box = part.getBoundingClientRect();
        if (box.height > 0 && box.top >= drawn.bottom - 1) end = Math.max(end, box.bottom);
      }
      const next = Math.floor((window.innerHeight - above - (end - drawn.bottom) - FOOT * scale) / scale);
      setRoom((was) => (was === next ? was : next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    if (main.current !== null) watch.observe(main.current);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  });

  const result = <ResultStrip state={state} commands={commands} link={shownLink} onCopy={copy} />;
  const band = (
    <div className="explore-band">
      <Band state={state} commands={commands} />
    </div>
  );
  const facts = <FactsStrip state={state} commands={commands} />;

  return (
    <StatusProvider state={state}>
      <div className="explore-host" style={lift > 0 ? { paddingTop: lift } : undefined}>
        <div className="explore" ref={root} data-wide={wide && !charted ? "" : undefined} data-chart={charted ? "" : undefined}>
          <h1 className="explore-h1">Explore</h1>
          <div className="explore-show">
            <ShowChoice state={state} onType={onType} />
          </div>
          <LensRail state={state} commands={commands} />
          <div className="explore-main" ref={main}>
            {charted ? (
              <>
                {result}
                <ExploreChart state={state} commands={commands} />
                {facts}
              </>
            ) : wide ? (
              <>
                <ExploreNeck state={state} commands={commands} left={room} />
                {/* The lens in words and what can be done with it, in a column beside the neck. */}
                <aside className="explore-inspector" aria-label="Result and details">
                  {result}
                  {band}
                  {facts}
                </aside>
              </>
            ) : (
              <>
                <ExploreNeck state={state} commands={commands} left={room} between={short ? result : null} />
                {short ? null : result}
                {band}
                {facts}
              </>
            )}
          </div>
        </div>
      </div>
    </StatusProvider>
  );
}
