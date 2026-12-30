import type { ChordDiagramVM } from "@gt/contracts";
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { useDensity } from "../../design";
import { ChordDiagram } from "../../parts";
import { ScaleProblem } from "../practice/Problem";
import { useWidth } from "./useMeasure";
import { useCommands, usePractice, usePracticeBeat, usePracticeFrame, useShell, type ExploreCommands, type ExploreState } from "../../session";

/** The pixels of 1 rem, which follow the reader's text size and the size of the app. */
const rootSize = (): number => (typeof window === "undefined" ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** Fret rows a box has at the most before the frets between the nut and the hand are left out of it. */
const ROWS = 5;

/**
 * A shape with an open string and the hand further up is drawn from the nut, up to twelve frets of it. Here it starts at
 * the hand, as in print: the open strings keep their o over it and the frets are numbered.
 */
function atHand(vm: ChordDiagramVM): ChordDiagramVM {
  const held = [...vm.dots.map((d) => d.row), ...vm.barres.map((b) => b.row)];
  const by = Math.min(...held) - 1;
  if (vm.rows <= ROWS || held.length === 0 || by <= 0) return vm;
  const rows = Math.max(4, Math.max(...held) - by);
  return { ...vm, baseFret: vm.baseFret + by, rows, dots: vm.dots.map((d) => ({ ...d, row: d.row - by })), barres: vm.barres.map((b) => ({ ...b, row: b.row - by })) };
}

/** One row of boxes: the diagrams in order, and under each its caption where there is one. */
interface Row {
  /** What the list is called to a screen reader. */
  name: string;
  /** Printed over the row. */
  heading?: string;
  boxes: readonly { diagram: ChordDiagramVM; caption?: string }[];
}

/** Pixels round a diagram: the frame of its box, a caption over it, and the gaps between boxes. */
const FRAME = 16;
const CAPTION = 28;
const GAP = 8;
/** What the button between two boxes adds to a box and its gap: 34 or 44 px, and the 4 px that the two gaps are more than one. */
const BETWEEN = { mouse: 38, touch: 48 };
const lower = (words = ""): string => words.slice(0, 1).toLowerCase() + words.slice(1);
/** The same for the shapes of a chord, which share the page with its strumming pattern (`data-snug` in explore.css): the least of a diagram in rem, the frame of its box, the gap, and across the frame and the gap. */
const SNUG = { least: 4, frame: 10, gap: 6, across: 20, heading: 48 };

/** The height, in pixels, that the shapes of a chord take in a strip this wide: a row for each lowest note, its name before it. */
export function snugHeight(rows: readonly { boxes: number; heading: boolean }[], width: number, rem: number): number {
  const wide = width - (rows.some((r) => r.heading) ? SNUG.heading : 0);
  const fits = (wide / Math.max(1, ...rows.map((r) => r.boxes)) - SNUG.across) / 1.27;
  const tall = Math.max(SNUG.least * rem, Math.min(fits, 17 * rem));
  const across = Math.max(1, Math.floor((wide + SNUG.gap) / (tall * 1.27 + SNUG.across)));
  const lines = rows.reduce((sum, r) => sum + (fits >= SNUG.least * rem ? 1 : Math.ceil(r.boxes / across)), 0);
  return lines === 0 ? 0 : Math.ceil(lines * (tall + SNUG.frame + SNUG.gap) - SNUG.gap);
}

/** The least of a diagram in rem: of one row of boxes, of several, and of an interval's, which are few and stay in one row. */
const LEAST = { one: 8, grouped: 6, interval: 4.5 };

/**
 * The height, in pixels, that the boxes take in a strip this wide, so that what comes after them stands right under them.
 * It follows the sizes in explore.css: a diagram is 1.27 times as wide as it is tall, and no smaller or larger than there.
 */
export function boxesHeight(rows: readonly { boxes: number }[], width: number, captioned: boolean, rem: number, interval = false, between = 0): number {
  const grouped = rows.length > 1;
  const least = (interval ? LEAST.interval : grouped ? LEAST.grouped : LEAST.one) * rem;
  const fits = (width / Math.max(1, ...rows.map((r) => r.boxes)) - 24 - between) / 1.27;
  const tall = Math.max(least, Math.min(fits, 17 * rem));
  const across = Math.max(1, Math.floor((width + GAP) / (tall * 1.27 + 24 + between)));
  const box = tall + FRAME + (captioned ? CAPTION : 0) + GAP;
  // What the rule in explore.css takes off for a row: with less than that the diagrams would shrink.
  const row = tall + (grouped ? 52 : captioned ? 42 : 14);
  return Math.ceil(rows.reduce((sum, r) => sum + Math.max(row, box * (fits >= least ? 1 : Math.ceil(r.boxes / across))), 0));
}

/**
 * Shapes as boxes under the neck, where the other lenses have the tab of their drill. A box is a button. They are as
 * large as lets all of them be seen; where there are too many for that they wrap, and scroll in their own strip.
 */
function Boxes({ rows, marked, next, colored = false, tagged = colored, pairs, onPress, low, snug = false, inked = false, interval, children }: { rows: readonly Row[]; marked: number | null; /** The one that comes after the marked one, where that is worth a mark of its own. */ next?: number | undefined; /** Now and next have their inks on the neck, and so their boxes too. */ colored?: boolean; /** Now and next are named in a corner while it plays: the captions keep clear of it, playing or not. */ tagged?: boolean; /** Neighbors can be practiced as a pair: a button between them does, and the boxes that are not of the pair are faint. */ pairs?: { first: number | null; onPress(first: number): void }; onPress(index: number): void; low: boolean; /** Set close, with the name of a row before it: they share the page with a strumming pattern. */ snug?: boolean; /** The colors of the neck say something else than fingers: the boxes are in ink. */ inked?: boolean; /** The boxes are an interval, the root and this degree. */ interval?: string | undefined; children?: ReactNode }): ReactNode {
  const strip = useRef<HTMLDivElement>(null);
  const width = useWidth(strip, 1200);
  const capo = useShell((s) => s.instrument.capo);
  // The marked shape may also be chosen on the neck, stepped to or played: its box is brought into view, inside the strip alone.
  useEffect(() => {
    const el = strip.current;
    if (el !== null && el.scrollHeight > el.clientHeight) el.querySelector("[aria-pressed=\"true\"]")?.scrollIntoView({ block: "nearest" });
  }, [rows, marked]);
  const between = useDensity() === "touch" ? BETWEEN.touch : BETWEEN.mouse;
  const grouped = rows.length > 1 || rows.some((r) => r.heading !== undefined);
  const captioned = rows.some((r) => r.boxes.some((b) => b.caption !== undefined));
  const sizes = rows.map((r) => ({ boxes: r.boxes.length, heading: r.heading !== undefined }));
  const room = snug ? snugHeight(sizes, width, rootSize()) : boxesHeight(sizes, width, captioned, rootSize(), interval !== undefined, pairs === undefined ? 0 : between);
  const fit = { "--explore-shape-count": Math.max(1, ...rows.map((r) => r.boxes.length)), "--explore-shape-rows": Math.max(1, rows.length), "--explore-shape-room": `${String(room)}px`, "--explore-shape-between": `${String(between)}px` } as CSSProperties;
  const faint = (i: number): boolean => pairs !== undefined && pairs.first !== null && i !== pairs.first && i !== pairs.first + 1;
  const list = ({ name, boxes }: Row, from: number): ReactNode => (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <ul className="explore-shapes" role="list" aria-label={name}>
      {boxes.map(({ diagram, caption }, i) => (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li key={from + i} role="listitem" data-faint={faint(from + i) ? "" : undefined}>
          <button type="button" className="explore-shape" data-control="command" aria-pressed={from + i === marked} data-next={from + i === next ? "" : undefined} onClick={() => onPress(from + i)}>
            {caption === undefined ? null : <span className="explore-shape-caption">{caption}</span>}
            {next === undefined || (from + i !== marked && from + i !== next) ? null : <span className="explore-shape-tag" data-part="at">{from + i === marked ? "Now" : "Next"}</span>}
            <ChordDiagram vm={diagram} mode={inked ? "play" : "explore"} bare nameBeside placed capo={capo} {...(interval === undefined ? {} : { interval })} />
          </button>
          {pairs === undefined || i === boxes.length - 1 ? null : (
            <button type="button" className="op-button op-command explore-shape-pair" data-control="toggle" aria-pressed={pairs.first === from + i} aria-label={`Loop ${lower(caption)} and ${lower(boxes[i + 1]?.caption)}`} onClick={() => pairs.onPress(from + i)}>
              <svg width={24} height={20} viewBox="0 0 24 20" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true" focusable="false">
                <path d="M3 6h17M15 1.5 20 6l-5 4.5M21 14H4M9 9.5 4 14l5 4.5" />
              </svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  let from = 0;
  return (
    <div ref={strip} className="explore-shape-strip" data-part="shapes" data-fills="" data-low={low ? "" : undefined} data-snug={snug ? "" : undefined} data-interval={interval === undefined ? undefined : ""} data-grouped={grouped ? "" : undefined} data-captioned={captioned ? "" : undefined} data-inked={colored ? "" : undefined} data-tagged={tagged ? "" : undefined} data-paired={pairs === undefined ? undefined : ""} style={fit}>
      {children}
      {rows.map((row) => {
        const first = from;
        from += row.boxes.length;
        return (
          <section key={row.name} className="explore-shape-group">
            {row.heading === undefined ? null : <h3>{row.heading}</h3>}
            {list(row, first)}
          </section>
        );
      })}
    </div>
  );
}

/** Every shape of the chord: a press puts it on the neck and sounds it, and the one on the neck is marked. Building a chord has none to choose from. */
export function Shapes({ state, commands, low }: { state: ExploreState; commands: ExploreCommands; low: boolean }): ReactNode {
  const { designer, voicings, voicingIndex, lowestNote } = state;
  const groups = lowestNote?.groups ?? null;
  const rows = useMemo((): Row[] => {
    if (designer.active || voicings.length === 0) return [];
    const boxes = voicings.map((v) => ({ diagram: atHand(v) }));
    return groups === null ? [{ name: "All shapes", boxes }] : groups.map((g) => ({ name: `${g.label} shapes`, heading: g.label, boxes: boxes.slice(g.from, g.from + g.count) }));
  }, [designer.active, voicings, groups]);
  return (
    <Boxes rows={rows} marked={voicingIndex} onPress={commands.pickVoicing} low={low} snug={rows.length > 0}>
      {designer.active ? null : <ScaleProblem />}
    </Boxes>
  );
}

/**
 * The triads on the neck, one box each in order up the neck. At rest a press shows that one alone and sounds it, and a
 * second press brings the others back. Start plays them as a progression, a bar each: the box that sounds is marked,
 * and a press goes on from there. On one string set the button between two of them loops that change alone.
 */
export function TriadBoxes({ triads, commands, low }: { triads: NonNullable<ExploreState["triads"]>; commands: ExploreCommands; low: boolean }): ReactNode {
  const { practice } = useCommands();
  const playing = usePractice((s) => s.playing === "scale");
  const bar = usePracticeFrame((f) => f?.bar ?? 0);
  const { pair, stringSet } = triads;
  const rows = useMemo((): Row[] => (triads.shapes.length === 0 ? [] : [{ name: "Triads up the neck", boxes: triads.shapes.map((t) => ({ diagram: atHand(t.diagram), caption: t.label })) }]), [triads.shapes]);
  const now = (pair ?? 0) + bar;
  const next = pair === null ? (bar + 1) % Math.max(1, triads.shapes.length) : pair + (bar === 0 ? 1 : 0);
  return (
    <Boxes rows={rows} marked={playing ? now : triads.picked} next={playing ? next : undefined} tagged {...(stringSet === "all" ? {} : { pairs: { first: pair, onPress: commands.pairTriads } })} onPress={playing ? practice.playTriad : commands.pickTriad} low={low} inked={triads.compareInversions && triads.stringSet !== "all"}>
      <ScaleProblem />
    </Boxes>
  );
}

/** The interval from a root on each string: a press sounds it from there, and the one that sounds, or did last, is marked. */
export function IntervalBoxes({ intervals, commands, low }: { intervals: ExploreState["intervals"]; commands: ExploreCommands; low: boolean }): ReactNode {
  const { shapes, picked, at } = intervals;
  const rows = useMemo((): Row[] => (picked === null || shapes.length === 0 ? [] : [{ name: `${picked.name} from each string`, boxes: shapes.map((s) => ({ diagram: s.diagram, caption: s.label })) }]), [picked, shapes]);
  return <Boxes rows={rows} marked={at} onPress={commands.playInterval} low={low} interval={picked?.number} />;
}

/** Two rows of six: the twelve keys as large as they can all be seen. */
const KEYS_IN_A_ROW = 6;

/**
 * The chords of the drill through the keys, in the order they are played: the one that sounds is marked in the ink it has on
 * the neck, the next one in its own. One chord a key: the twelve keys. Several shapes a key: the shapes of this key and of the
 * next one, each key keeping its row until its turn is over. A low window has room for one row. A press goes on from that
 * chord, or starts there.
 */
export function KeyBoxes({ low }: { low: boolean }): ReactNode {
  const { practice } = useCommands();
  const diagrams = usePractice((s) => s.keys.diagrams);
  const names = usePractice((s) => s.keys.names);
  const where = usePractice((s) => s.keys.where);
  const at = usePracticeBeat((b) => b.keyIndex) ?? 0;
  // The chords by key; without shapes to tell apart, by six of the keys.
  const groups = useMemo((): number[][] => {
    const out: number[][] = [];
    diagrams.forEach((_, i) => {
      const last = out.at(-1);
      if (last === undefined || (where.length > 0 ? names[i] !== names[i - 1] : last.length === KEYS_IN_A_ROW)) out.push([i]);
      else last.push(i);
    });
    return out;
  }, [diagrams, names, where]);
  const g = Math.max(0, groups.findIndex((group) => group.includes(at)));
  const pair = where.length > 0 ? (g % 2 === 0 ? [g, g + 1] : [(g + 1) % groups.length, g]) : [g - (g % 2), g - (g % 2) + 1];
  const [top, bottom] = [pair[0] ?? 0, pair[1] ?? 0];
  const shown = useMemo(() => (low ? [groups[g] ?? []] : [groups[top] ?? [], groups[bottom] ?? []]), [groups, low, g, top, bottom]);
  const rows = useMemo(
    (): Row[] =>
      shown.flatMap((group) => {
        const boxes = group.flatMap((n) => {
          const d = diagrams[n];
          return d === undefined ? [] : [{ diagram: atHand(d), caption: where[n] === undefined ? (names[n] ?? "") : `${names[n] ?? ""} (${where[n]})` }];
        });
        const name = names[group[0] ?? 0] ?? "";
        if (boxes.length === 0) return [];
        return [{ name: where.length > 0 ? `${name} up the neck` : `Six keys from ${name}`, boxes }];
      }),
    [shown, diagrams, names, where],
  );
  const order = shown.flat();
  return <Boxes rows={rows} marked={order.indexOf(at)} next={order.indexOf((at + 1) % Math.max(1, diagrams.length))} onPress={(i) => practice.playKey(order[i] ?? 0)} low={low} inked colored />;
}
