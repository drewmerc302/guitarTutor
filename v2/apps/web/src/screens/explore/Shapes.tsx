import type { ChordDiagramVM } from "@gt/contracts";
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { ChordDiagram } from "../../parts";
import { ScaleProblem } from "../practice/Problem";
import { useCommands, usePractice, usePracticeBeat, usePracticeFrame, type ExploreCommands, type ExploreState } from "../../session";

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

/**
 * Shapes as boxes under the neck, where the other lenses have the tab of their drill. A box is a button. They are as
 * large as lets all of them be seen; where there are too many for that they wrap, and scroll in their own strip.
 */
function Boxes({ rows, marked, next, onPress, low, children }: { rows: readonly Row[]; marked: number | null; /** The one that comes after the marked one, where that is worth a mark of its own. */ next?: number; onPress(index: number): void; low: boolean; children?: ReactNode }): ReactNode {
  const strip = useRef<HTMLDivElement>(null);
  // The marked shape may also be chosen on the neck, stepped to or played: its box is brought into view, inside the strip alone.
  useEffect(() => {
    const el = strip.current;
    if (el !== null && el.scrollHeight > el.clientHeight) el.querySelector("[aria-pressed=\"true\"]")?.scrollIntoView({ block: "nearest" });
  }, [rows, marked]);
  const grouped = rows.length > 1 || rows.some((r) => r.heading !== undefined);
  const captioned = rows.some((r) => r.boxes.some((b) => b.caption !== undefined));
  const fit = { "--explore-shape-count": Math.max(1, ...rows.map((r) => r.boxes.length)), "--explore-shape-rows": Math.max(1, rows.length) } as CSSProperties;
  const list = ({ name, boxes }: Row, from: number): ReactNode => (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <ul className="explore-shapes" role="list" aria-label={name}>
      {boxes.map(({ diagram, caption }, i) => (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li key={from + i} role="listitem">
          <button type="button" className="explore-shape" data-control="command" aria-pressed={from + i === marked} data-next={from + i === next ? "" : undefined} onClick={() => onPress(from + i)}>
            {caption === undefined ? null : <span className="explore-shape-caption">{caption}</span>}
            <ChordDiagram vm={diagram} bare nameBeside placed />
          </button>
        </li>
      ))}
    </ul>
  );
  let from = 0;
  return (
    <div ref={strip} className="explore-shape-strip" data-part="shapes" data-fills="" data-low={low ? "" : undefined} data-grouped={grouped ? "" : undefined} data-captioned={captioned ? "" : undefined} data-inked={next === undefined ? undefined : ""} style={fit}>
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
    <Boxes rows={rows} marked={voicingIndex} onPress={commands.pickVoicing} low={low}>
      {designer.active ? null : <ScaleProblem />}
    </Boxes>
  );
}

/**
 * The triads on the neck, one box each in order up the neck. At rest a press shows that one alone and sounds it, and a
 * second press brings the others back. Start plays them as a progression, a bar each: the box that sounds is marked,
 * and a press goes on from there.
 */
export function TriadBoxes({ triads, commands, low }: { triads: NonNullable<ExploreState["triads"]>; commands: ExploreCommands; low: boolean }): ReactNode {
  const { practice } = useCommands();
  const playing = usePractice((s) => s.playing === "scale");
  const bar = usePracticeFrame((f) => f?.bar ?? 0);
  const rows = useMemo((): Row[] => (triads.shapes.length === 0 ? [] : [{ name: "Triads up the neck", boxes: triads.shapes.map((t) => ({ diagram: atHand(t.diagram), caption: t.label })) }]), [triads.shapes]);
  return (
    <Boxes rows={rows} marked={playing ? bar : triads.picked} onPress={playing ? practice.playTriad : commands.pickTriad} low={low}>
      <ScaleProblem />
    </Boxes>
  );
}

/** Two rows of six: the twelve keys as large as they can all be seen. */
const KEYS_IN_A_ROW = 6;

/**
 * The chord in each of the twelve keys, in the order it is played: the one that sounds is marked in the ink it has on the
 * neck, the next one in its own. A press goes on from that key, or starts there.
 */
export function KeyBoxes({ low }: { low: boolean }): ReactNode {
  const { practice } = useCommands();
  const diagrams = usePractice((s) => s.keys.diagrams);
  const names = usePractice((s) => s.keys.names);
  const at = usePracticeBeat((b) => b.keyIndex) ?? 0;
  const rows = useMemo((): Row[] => {
    const boxes = diagrams.map((d, i) => ({ diagram: atHand(d), caption: names[i] ?? "" }));
    return [boxes.slice(0, KEYS_IN_A_ROW), boxes.slice(KEYS_IN_A_ROW)].flatMap((b, i) => (b.length === 0 ? [] : [{ name: i === 0 ? "The first six keys" : "The last six keys", boxes: b }]));
  }, [diagrams, names]);
  return <Boxes rows={rows} marked={at} next={(at + 1) % Math.max(1, diagrams.length)} onPress={practice.playKey} low={low} />;
}
