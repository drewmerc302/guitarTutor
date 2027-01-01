import type { MarkerColorKey, MarkerVM, NeckVM, TabRibbonVM } from "@gt/contracts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Go, useScale } from "../../design";
import { leastHeight, mostHeight, NEXT_RING, SOLO_RING, useReducedMotion, type NeckFollow } from "../../neck";
import { TabRibbon } from "../../parts";
import { FASTEST_RIFF, SLOWEST_RIFF, useCommands, type RiffMark, type RiffNeck, type RiffNow } from "../../session";
import { FollowNeck } from "./FollowNeck";
import { Tempo } from "./PlayParts";
import { placeOn } from "./ProgressionNeck";
import { useSay } from "./Status";
import { useWidth } from "./useWidth";
import { bpmWords } from "./words";

/** What the Licks and the Technique page share: Start and the tempo, the neck and the tab that go along, and what moves on them. */

type Playing = "no" | "loading" | "yes";

/** Start and Pause, on the page and on the space bar; what is played is said. */
export function useStartKey(playing: Playing, title: string, tempo: number, { start, pause }: { start(): Promise<void>; pause(): void }): () => void {
  const { shell } = useCommands();
  const say = useSay();
  const toggle = useCallback((): void => {
    if (playing === "no") void start();
    else pause();
  }, [playing, start, pause]);
  useEffect(() => {
    shell.setDrillKey(toggle);
    return () => shell.setDrillKey(null);
  }, [shell, toggle]);
  const was = useRef(playing);
  useEffect(() => {
    if (was.current === playing) return;
    was.current = playing;
    say(playing === "yes" ? `Started ${title} at ${bpmWords(tempo)}` : playing === "loading" ? "Loading the sounds" : "Paused");
  }, [playing]);
  return toggle;
}

export interface RiffTransportProps {
  readonly playing: Playing;
  readonly problem: string | null;
  readonly tempo: number;
  toggle(): void;
  onTempo(bpm: number): void;
}

export function RiffTransport({ playing, problem, tempo, toggle, onTempo }: RiffTransportProps): ReactNode {
  const words = playing === "no" ? "Start" : playing === "yes" ? "Pause" : "Loading";
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <Go large glyph={playing === "no" ? "play" : "pause"} aria-label={playing === "loading" ? "Loading the sounds, press to stop" : undefined} onClick={toggle}>
        {words}
      </Go>
      {problem === null ? null : (
        <p className="practice-why" role="alert" data-part="why-held">
          {problem}
        </p>
      )}
      <Tempo tempo={tempo} slowest={SLOWEST_RIFF} fastest={FASTEST_RIFF} onChange={onTempo} />
    </section>
  );
}

/** What there is to choose from folds away while it plays, and is there again when it is asked for. */
export function useFold(playing: Playing): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(playing === "no");
  const was = useRef(playing);
  if (was.current !== playing) {
    if (was.current === "no") setOpen(false);
    was.current = playing;
  }
  return [open, setOpen];
}

/** The line that is always there, so that nothing under it moves: what to do now, and how long until that changes. */
export function Strip({ head, line, count, yours = false }: { readonly head: string; readonly line: string; readonly count?: string | undefined; readonly yours?: boolean }): ReactNode {
  return (
    <p className="jam-turn" data-part="turn" data-who={yours ? "you" : "band"}>
      <strong>{head}</strong>
      <span className="jam-turn-line">{line}</span>
      {count === undefined ? null : (
        <span className="jam-turn-count" aria-hidden="true">
          {count}
        </span>
      )}
    </p>
  );
}

const keyOf = (m: RiffMark): string => `${String(m.is)}:${String(m.string)}:${String(m.fret)}`;
const colorOf = ({ is }: RiffMark): MarkerColorKey => (is === "root" ? "role:root" : is === "note" ? "inversion:0" : is === "scale" ? "role:scaleTone" : `finger:${is}`);

function markersOf(neck: NeckVM, marks: readonly RiffMark[]): MarkerVM[] {
  return marks.flatMap((mark, z) => {
    const at = placeOn(neck, mark.string, mark.fret);
    if (at === null) return [];
    return [
      {
        key: keyOf(mark),
        kind: "context",
        string: mark.string,
        fret: mark.fret,
        rest: at,
        displacement: { along: 0, across: 0 },
        at,
        role: mark.is === "root" ? "root" : mark.is === "scale" ? "scaleTone" : "chordTone",
        colorKey: colorOf(mark),
        shape: "circle",
        label: mark.label,
        a11yLabel: "",
        z,
      } satisfies MarkerVM,
    ];
  });
}

/** What the gauge beside the neck needs, for its words and its button. */
const GAUGE_LEAST = 250;

/** The neck of a short piece, and what stands beside it, with a ring for every place: the page shows the one that sounds and the one that is next. */
export function PieceNeck({ shown, title, children }: { readonly shown: RiffNeck; readonly title: string; readonly children?: ReactNode }): ReactNode {
  const scale = useScale();
  const beside = children !== undefined && children !== null;
  const { neck, marks, elsewhere, places, from, to, words } = shown;
  const least = leastHeight(neck.strings);
  const markers = useMemo(() => markersOf(neck, marks), [neck, marks]);
  const fingers = marks.some((m) => typeof m.is === "number" && m.label === String(m.is));
  const follow = useMemo((): NeckFollow => {
    const on = (spots: RiffNeck["places"]) => spots.flatMap(({ string, fret }) => placeOn(neck, string, fret) ?? []);
    return { quiet: new Set(marks.filter((m) => m.is === "scale").map(keyOf)), dots: on(elsewhere), landings: [], moves: [], solo: on(places), next: true };
  }, [neck, marks, elsewhere, places]);
  return (
    <>
      <div className="riff-stage" data-beside={beside ? "" : undefined} style={{ minHeight: beside ? Math.max(least, GAUGE_LEAST * scale) : least, maxHeight: mostHeight(neck.strings) * scale }}>
        <FollowNeck neck={neck} markers={markers} follow={follow} from={from} to={to} title={title} fingers={fingers} />
        {children}
      </div>
      <p className="op-hidden" data-part="neck-words">
        {words}
      </p>
    </>
  );
}

/** Ticks of a bar, as the tab was made with. */
const BAR = 3840;
/** Where the first note of the tab stands, and what is free after its end: as the tab itself has it. */
const TAB_LEFT = 24;
const TAB_RIGHT = 6;
/** The least room that a column of the tab needs. */
const COLUMN = 23;
const MARKER = "riff-marker";

/** A stroke of the pick, as it is written: down is a bracket that is open at the foot, up is a wedge. */
function Strokes({ strokes, wide }: { readonly strokes: readonly { x: number; down: boolean }[]; readonly wide: number }): ReactNode {
  return (
    <svg className="riff-strokes" width={wide + TAB_LEFT + TAB_RIGHT} height={16} aria-hidden="true" data-part="strokes">
      {strokes.map(({ x, down }) => {
        const at = TAB_LEFT + x * wide;
        return <path key={x} data-stroke={down ? "down" : "up"} d={down ? `M${String(at - 5)} 14 V3 H${String(at + 5)} V14` : `M${String(at - 5)} 2 L${String(at)} 14 L${String(at + 5)} 2`} />;
      })}
    </svg>
  );
}

/** The tab of a short piece, all of it beside each other, with a mark that goes along. */
export function PieceTab({ tab, strokes = null }: { readonly tab: TabRibbonVM; readonly strokes?: readonly { x: number; down: boolean }[] | null }): ReactNode {
  const [host, room] = useWidth<HTMLDivElement>();
  const columns = Math.max(...tab.bars.map((b) => b.columns.length)) * tab.bars.length;
  const width = Math.max(room, columns * COLUMN + TAB_LEFT + TAB_RIGHT);
  const wide = width - TAB_LEFT - TAB_RIGHT;
  return (
    <div ref={host} className="riff-tab" data-part="riff-tab">
      <div className="riff-tab-page" style={{ width }}>
        {strokes === null ? null : <Strokes strokes={strokes} wide={wide} />}
        <TabRibbon ribbon={tab} span={{ startTick: 0, endTick: tab.bars.length * BAR }} width={width} form="still" title="Tab" trimmed />
        <span className="riff-marker" data-part={MARKER} data-wide={wide} data-beats={tab.bars.length * 4} aria-hidden="true" />
      </div>
    </div>
  );
}

/** Moves what goes with every frame, past React: the rings on the neck, and the mark on the tab. `more` moves what else a page has. */
export function useRiffFrames(main: RefObject<HTMLElement | null>, now: () => RiffNow, playing: boolean, drawn: readonly unknown[], more?: () => void): void {
  // With less motion the mark goes from beat to beat.
  const reduced = useReducedMotion();
  const draw = useCallback((): void => {
    const box = main.current;
    if (box === null) return;
    const { x, now: sounds, next } = now();
    const show = (part: string, on: readonly number[]): void => box.querySelectorAll(`[data-part="${part}"]`).forEach((ring, i) => ring.setAttribute("visibility", on.includes(i) ? "visible" : "hidden"));
    show(SOLO_RING, sounds);
    // A place that sounds and comes again has the whole ring.
    show(NEXT_RING, next.filter((i) => !sounds.includes(i)));
    const marker = box.querySelector<HTMLElement>(`[data-part="${MARKER}"]`);
    if (marker !== null) {
      const beats = Number(marker.dataset.beats);
      const at = TAB_LEFT + (reduced ? Math.floor(x * beats + 1e-6) / beats : x) * Number(marker.dataset.wide);
      marker.style.transform = `translateX(${at.toFixed(1)}px)`;
      // A tab that is wider than its place turns its page when the mark comes to the side.
      const host = marker.closest<HTMLElement>(`[data-part="riff-tab"]`);
      if (playing && host !== null && host.scrollWidth > host.clientWidth + 1 && (at > host.scrollLeft + host.clientWidth - 2 * COLUMN || at < host.scrollLeft)) host.scrollLeft = at - 2 * COLUMN;
    }
    more?.();
  }, [main, now, more, playing, reduced]);
  useEffect(() => {
    if (!playing) return undefined;
    let frame = requestAnimationFrame(function step() {
      draw();
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, draw]);
  useLayoutEffect(draw, [draw, ...drawn]);
  // The neck is drawn when its room was measured, and that is after the page: once more then.
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(draw));
    return () => cancelAnimationFrame(frame);
  }, [draw, ...drawn]);
}

/** A small picture of a lick: its notes on the six strings, from left to right. */
export function LickShape({ dots }: { readonly dots: readonly { x: number; string: number }[] }): ReactNode {
  const y = (string: number): number => 5 + (string - 1) * 6;
  return (
    <svg className="riff-shape" viewBox="0 0 120 40" aria-hidden="true" focusable="false">
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <line key={s} x1={0} x2={120} y1={y(s)} y2={y(s)} />
      ))}
      {dots.map(({ x, string }, i) => (
        <circle key={i} cx={5 + x * 112} cy={y(string)} r={3.4} />
      ))}
    </svg>
  );
}

/** Said where the strings are not as far apart as the shapes need. */
export function OtherGuitar(): ReactNode {
  return (
    <p className="riff-note" data-part="other-guitar">
      These are written for a guitar in standard tuning, so that is what the neck shows here.
    </p>
  );
}

/** The button that brings back what there is to choose from. */
export function FoldButton({ open, what, controls, onOpen }: { readonly open: boolean; readonly what: string; readonly controls: string; onOpen(open: boolean): void }): ReactNode {
  return (
    <Button aria-expanded={open} aria-controls={open ? controls : undefined} onClick={() => onOpen(!open)}>
      {open ? "Done" : what}
    </Button>
  );
}
