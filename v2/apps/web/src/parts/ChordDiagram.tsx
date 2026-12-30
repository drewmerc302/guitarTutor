import type { ChordDiagramVM } from "@gt/contracts";
import { memo, type ReactNode } from "react";
import { color, markerInk, rule } from "../design";
import type { NeckMode } from "../neck";
import { round, Wood } from "./type";
import { chordWords } from "./words";

/**
 * A chord diagram: strings upright, the lowest on the left, the nut on top. Its
 * accessible name says the whole shape, string by string.
 */
export interface ChordDiagramProps {
  vm: ChordDiagramVM;
  size?: "small" | "large";
  /** Explore prints each finger in its color, as on the neck, and the root in a ring; Play prints in ink only, the root solid. */
  mode?: NeckMode;
  /** Leaves out the name and "n of N", where they are set beside the diagram. The accessible name keeps them. */
  bare?: boolean;
  /** The chord's name is read out beside the diagram: leaves it out of the accessible name. */
  nameBeside?: boolean;
  /** Finds the hand's place by itself: a number beside every fret, and the dots of the fretboard. */
  placed?: boolean;
  /** The fret of the neck the capo is on: the frets are counted from it, and the dots of the fretboard stay where they are. */
  capo?: number;
  /** The shape is an interval, the root and this degree: the dots say so, in the inks of the neck, open strings too. */
  interval?: string;
}

/** The accessible name of an interval's box: where its two notes are. */
function intervalSpoken(vm: ChordDiagramVM, degree: string): string {
  const at = (string: number, row: number | null): string => `${row === null ? "open" : `fret ${String(vm.baseFret + row - 1)}`} on string ${String(string)}`;
  const root = vm.dots.find((d) => d.isRoot);
  const note = vm.dots.find((d) => !d.isRoot);
  // The root is the lower string of two open ones.
  const open = [...vm.open].sort((a, b) => b - a);
  const rootAt = root === undefined ? at(open.shift() ?? 0, null) : at(root.string, root.row);
  return `Root ${rootAt}, ${degree} ${note === undefined ? at(open[0] ?? 0, null) : at(note.string, note.row)}`;
}

/** Pixels between strings and between frets, disc radius, and type sizes. */
const SIZES = {
  small: { string: 22, fret: 27, r: 9.5, finger: 15, name: 24, text: 15, mark: 5 },
  large: { string: 34, fret: 44, r: 15, finger: 24, name: 36, text: 24, mark: 7.5 },
} as const;

/** The frets with a dot on the fretboard, by their place in the octave; the twelfth has two. */
const DOTTED: ReadonlySet<number> = new Set([0, 3, 5, 7, 9]);
const dotted = (fret: number): boolean => fret > 0 && DOTTED.has(fret % 12);

/** From this row down a shape drawn from the nut is no longer read by counting the frets. */
const DEEP_ROW = 4;

export const ChordDiagram = memo(function ChordDiagram({ vm, size = "small", mode = "explore", bare = false, nameBeside = false, placed = false, capo = 0, interval }: ChordDiagramProps): ReactNode {
  const s = SIZES[size];
  // Beside the grid there is room for a base fret of two figures.
  const left = (placed ? 2.6 : 2.1) * s.text;
  // An open string of an interval has a dot with a number in it, which needs more room over the nut than a ring.
  const top = (bare ? 0 : 1.15 * s.name) + (interval === undefined ? 3.4 : 4.6) * s.mark;
  const [w, h] = [s.string * (vm.strings - 1), s.fret * vm.rows];
  const width = Math.ceil(left + w + s.r + 4);
  const counted = !bare && vm.count > 1;
  const height = Math.ceil(top + h + (counted ? 27 : 4));
  const stringX = (string: number): number => round(left + s.string * (vm.strings - string));
  const rowY = (row: number): number => round(top + s.fret * (row - 0.5));
  const markY = round(top - (interval === undefined ? 1.7 : 2.5) * s.mark);
  // A shape that is drawn from the nut but lies further down (the engine gives a base fret of 1 for it) is not counted by eye: each row that holds a finger is numbered.
  const held = [...new Set([...vm.dots.map((d) => d.row), ...vm.barres.map((b) => b.row)])].sort((a, b) => a - b);
  const numbered = !placed && vm.baseFret <= 1 && held.some((row) => row >= DEEP_ROW) ? held : [];
  const first = Math.max(1, vm.baseFret);
  const frets = placed ? Array.from({ length: vm.rows }, (_, i) => ({ row: i + 1, fret: first + i })) : [];
  const middle = left + w / 2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={interval === undefined ? chordWords(vm, !nameBeside) : intervalSpoken(vm, interval)}
      data-chord={size}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: "block" }}
    >
      {bare ? null : (
        <Wood part="name" x={middle} y={s.name * 0.45} px={s.name} weight={900}>
          {vm.name}
        </Wood>
      )}
      {frets.flatMap(({ row, fret }) =>
        dotted(fret + capo) ? ((fret + capo) % 12 === 0 ? [0.3, 0.7] : [0.5]).map((at) => <circle key={`${String(row)}:${String(at)}`} data-part="inlay" cx={round(left + w * at)} cy={rowY(row)} r={round(s.r * 0.4)} fill={color.ink} fillOpacity={0.3} />) : [],
      )}
      {Array.from({ length: vm.rows + 1 }, (_, i) => {
        const nut = i === 0 && vm.baseFret <= 1;
        const y = round(top + i * s.fret);
        return (
          <line
            key={i}
            data-part={nut ? "nut" : "fret"}
            x1={round(left - 1)}
            y1={y}
            x2={round(left + w + 1)}
            y2={y}
            stroke={color.ink}
            strokeWidth={nut ? (size === "small" ? 6 : rule.block) : rule.fine}
          />
        );
      })}
      {Array.from({ length: vm.strings }, (_, i) => (
        <line key={i} data-part="string" x1={stringX(i + 1)} y1={round(top)} x2={stringX(i + 1)} y2={round(top + h)} stroke={color.ink} strokeWidth={rule.fine} />
      ))}
      {placed || vm.baseFret <= 1 ? null : (
        <Wood part="base-fret" x={left - s.r - 5} y={rowY(1)} px={s.text} anchor="end">
          {String(vm.baseFret)}
        </Wood>
      )}
      {frets.map(({ row, fret }) => (
        <Wood key={`n${String(row)}`} part="fret-number" x={left - s.r - 13} y={rowY(row)} px={s.text} weight={dotted(fret + capo) ? 900 : 600} fill={dotted(fret + capo) ? color.ink : color.faded} anchor="end">
          {String(fret)}
        </Wood>
      ))}
      {numbered.map((row) => (
        <Wood key={row} part="fret-number" x={left - s.r - 5} y={rowY(row)} px={s.text} anchor="end">
          {String(row)}
        </Wood>
      ))}
      {vm.barres.map((b) => (
        <line
          key={b.row}
          data-part="barre"
          x1={stringX(b.toString)}
          y1={rowY(b.row)}
          x2={stringX(b.fromString)}
          y2={rowY(b.row)}
          stroke={color.ink}
          strokeWidth={round(s.r * 1.1)}
        />
      ))}
      {(interval === undefined ? vm.dots : []).map((d) => {
        const colored = mode === "explore";
        const ink = colored && d.finger !== undefined ? markerInk(`finger:${d.finger}`) : null;
        const solid = d.isRoot && !colored;
        const ringed = d.isRoot && colored;
        const fill = solid ? color.ink : ink === null ? color.paper : color[ink.fill];
        const [x, y] = [stringX(d.string), rowY(d.row)];
        return (
          <g key={d.string} data-part="dot" data-string={d.string} data-root={d.isRoot ? "" : undefined}>
            {ringed ? <circle data-part="root-ring" cx={x} cy={y} r={round(s.r * 1.08)} fill={color.paper} stroke={color.ink} strokeWidth={rule.fine} /> : null}
            <circle cx={x} cy={y} r={ringed ? round(s.r * 0.78) : s.r} fill={fill} stroke={color.ink} strokeWidth={size === "small" ? rule.fine : rule.plain} />
            {d.finger === undefined ? null : (
              <Wood part="finger" x={x} y={y} px={ringed ? round(s.finger * 0.85) : s.finger} fill={solid ? color.paper : ink === null ? color.ink : color[ink.label]}>
                {String(d.finger)}
              </Wood>
            )}
          </g>
        );
      })}
      {interval === undefined
        ? null
        : [...vm.dots.map((d) => ({ string: d.string, y: rowY(d.row), r: s.r * 1.1, root: d.isRoot })), ...[...vm.open].sort((a, b) => b - a).map((string, i) => ({ string, y: markY, r: s.mark * 1.6, root: i === 0 && !vm.dots.some((d) => d.isRoot) }))].map((d) => {
            const ink = markerInk(d.root ? "role:root" : "role:scaleTone");
            return (
              <g key={d.root ? "root" : "note"} data-part="dot" data-string={d.string} data-root={d.root ? "" : undefined}>
                <circle cx={stringX(d.string)} cy={d.y} r={round(d.r)} fill={color[ink.fill]} stroke={color.ink} strokeWidth={rule.fine} />
                <Wood part="degree" x={stringX(d.string)} y={d.y} px={round(d.r * 1.45)} fill={color[ink.label]}>
                  {d.root ? "1" : interval}
                </Wood>
              </g>
            );
          })}
      {(interval === undefined ? vm.open : []).map((string) => (
        <circle key={string} data-part="open" cx={stringX(string)} cy={markY} r={s.mark} fill="none" stroke={color.ink} strokeWidth={rule.fine} />
      ))}
      {vm.muted.map((string) => {
        const [x, d] = [stringX(string), s.mark];
        return (
          <path
            key={string}
            data-part="muted"
            d={`M${round(x - d)},${round(markY - d)} L${round(x + d)},${round(markY + d)} M${round(x - d)},${round(markY + d)} L${round(x + d)},${round(markY - d)}`}
            stroke={color.ink}
            strokeWidth={rule.plain}
          />
        );
      })}
      {counted ? (
        <Wood part="count" x={middle} y={top + h + 15} px={18} weight={700}>
          {`${vm.index} of ${vm.count}`}
        </Wood>
      ) : null}
    </svg>
  );
});
