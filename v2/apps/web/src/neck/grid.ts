import type { MarkerVM, NeckVM, Point } from "@gt/contracts";
import { fmt, type Box, type Size } from "../reference/geometry";
import { stringSpacing, toDrawing } from "./layout";

/**
 * The neck as a grid for the keyboard and assistive technology (04 section 8):
 * a row for every string, a cell for every fret in view. This file holds what
 * needs no drawing: which cells there are, where they are, and where an arrow
 * key goes from one.
 */

/** A place on the neck. Fret 0 is the open string. */
export interface GridCell {
  string: number;
  fret: number;
}

/** What the grid does for the screen that uses it. */
export interface NeckGridOptions {
  /** A position was tapped, or Enter or Space was pressed on it. */
  onPlay(string: number, fret: number): void;
  /** Places the player has put down (a chord being built): each is framed on the neck. */
  picked?: readonly GridCell[] | undefined;
  /** Moving along the neck: dragging it or pushing a key past the last fret in view. Left out, the neck stays where it is. */
  pan?: NeckPan | undefined;
}

/** What moving along the neck needs to know and to do. */
export interface NeckPan {
  /** The first fret in view. */
  loFret: number;
  /** The last fret of the instrument: the window does not slide past it. */
  maxFret: number;
  /** Asks for the window to start at this fret. */
  onPan(loFret: number): void;
  /** A key pressed at the end of the neck, where the window cannot slide any further. */
  onEnd?(end: "high" | "low"): void;
}

/** A cell with the rectangle it answers a touch in, and its centre, in pixels of the drawing. */
export interface GridPlace extends GridCell {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface GridRow {
  string: number;
  /** In order of fret, lowest first. */
  cells: readonly GridPlace[];
}

/** The frets of the columns, lowest first: the open strings come first when the nut is in view or a note sits on one. */
export function gridFrets(neck: NeckVM, markers: readonly { fret: number }[]): number[] {
  const { loFret, hiFret } = neck.frets;
  const open = neck.nut !== null || loFret === 0 || markers.some((m) => m.fret === 0);
  const frets: number[] = open ? [0] : [];
  for (let fret = Math.max(loFret, 1); fret <= hiFret; fret++) frets.push(fret);
  return frets;
}

const alongOf = (neck: NeckVM, p: Point): number => (neck.orientation === "horizontal" ? p.x : p.y);
const acrossOf = (neck: NeckVM, p: Point): number => (neck.orientation === "horizontal" ? p.y : p.x);
const unitPoint = (neck: NeckVM, along: number, across: number): Point => (neck.orientation === "horizontal" ? { x: along, y: across } : { x: across, y: along });

/** Where fret wire `w` crosses the neck, as a coordinate along it in the unit box; wire 0 is the nut. */
function wireAlong(neck: NeckVM, w: number): number | undefined {
  const wire = neck.fretWires.find((x) => x.fret === w);
  const line = wire?.line ?? (w === 0 ? neck.nut?.line : undefined);
  return line === undefined ? undefined : alongOf(neck, line.from);
}

/** Along the neck in the unit box, the middle of a fret's space: the same place a marker's resting position is. */
function fretMiddle(neck: NeckVM, fret: number): number {
  if (fret >= 1) {
    const [a, b] = [wireAlong(neck, fret - 1), wireAlong(neck, fret)];
    if (a !== undefined && b !== undefined) return (a + b) / 2;
  }
  if (neck.openColumn !== null) {
    const { x, y, w, h } = neck.openColumn;
    return neck.orientation === "horizontal" ? x + w / 2 : y + h / 2;
  }
  // Open strings with the nut out of view stand outside the first fret, where the drawing puts them in the margin.
  const first = wireAlong(neck, Math.max(neck.frets.loFret - 1, 0)) ?? 0;
  const second = wireAlong(neck, neck.frets.loFret) ?? first + 0.1;
  return first - (second - first);
}

/** Every cell of `frets` on every string, the way the drawing places it. */
export function gridLayout(neck: NeckVM, box: Box, size: Size, frets: readonly number[]): GridRow[] {
  const horizontal = neck.orientation === "horizontal";
  const spacing = stringSpacing(neck, box);
  const lines = neck.stringLines;
  // Where each fret's column is along the neck, in pixels.
  const middle = frets.map((fret) => {
    const along = fretMiddle(neck, fret);
    const at = toDrawing(neck, box, size, unitPoint(neck, along, acrossOf(neck, lines[0]?.line.from ?? { x: 0, y: 0 })));
    return { fret, at: horizontal ? at.x : at.y };
  });
  // Each cell reaches half way to its neighbours; the cells at the ends reach as far as the next one is away, within the drawing.
  const order = [...middle].sort((a, b) => a.at - b.at);
  const limit = horizontal ? size.width : size.height;
  const edges = new Map<number, [number, number]>();
  order.forEach(({ fret, at }, i) => {
    const before = order[i - 1];
    const after = order[i + 1];
    const toAfter = after === undefined ? undefined : (after.at - at) / 2;
    const toBefore = before === undefined ? undefined : (at - before.at) / 2;
    const [near, far] = [toBefore ?? toAfter ?? 0, toAfter ?? toBefore ?? 0];
    edges.set(fret, [Math.max(0, at - near), Math.min(limit, at + far)]);
  });
  return lines.map(({ string, line }): GridRow => {
    const across = acrossOf(neck, line.from);
    return {
      string,
      cells: frets.map((fret): GridPlace => {
        const [from, to] = edges.get(fret) ?? [0, 0];
        const centre = toDrawing(neck, box, size, unitPoint(neck, fretMiddle(neck, fret), across));
        const acrossPx = horizontal ? centre.y : centre.x;
        return {
          string,
          fret,
          x: fmt(horizontal ? from : acrossPx - spacing / 2),
          y: fmt(horizontal ? acrossPx - spacing / 2 : from),
          width: fmt(horizontal ? to - from : spacing),
          height: fmt(horizontal ? spacing : to - from),
          cx: fmt(centre.x),
          cy: fmt(centre.y),
        };
      }),
    };
  });
}

/** What a key does on the grid, as a step to the right and down on the screen. */
const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * Where an arrow key goes from `at`: the neighbour on that side of the screen.
 * Home and End go to the lowest and highest fret of the string. `null` when
 * there is nothing further that way, `undefined` for a key that is not for
 * moving.
 */
export function moveInGrid(neck: NeckVM, frets: readonly number[], at: GridCell, key: string): GridCell | null | undefined {
  if (key === "Home" || key === "End") {
    const fret = key === "Home" ? frets[0] : frets[frets.length - 1];
    return fret === undefined || fret === at.fret ? null : { string: at.string, fret };
  }
  const step = STEPS[key];
  if (step === undefined) return undefined;
  const [dx, dy] = step;
  const horizontal = neck.orientation === "horizontal";
  const left = neck.handedness === "left";
  // Lying down, string 1 is on top and only the frets change direction with the hand; upright, the nut is on top and only the strings do.
  const along = horizontal ? (left ? -dx : dx) : dy;
  const stringStep = horizontal ? dy : left ? dx : -dx;
  const string = at.string + stringStep;
  if (string < 1 || string > neck.strings) return null;
  const at0 = Math.max(0, frets.indexOf(at.fret));
  const fret = frets[at0 + along];
  return fret === undefined ? null : { string, fret };
}

/** Where the keyboard starts: the root in view, else the first note, else the first string at the first fret. */
export function startCell(rows: readonly GridRow[], markers: readonly MarkerVM[]): GridCell {
  const has = (m: MarkerVM): boolean => rows[m.string - 1]?.cells.some((c) => c.fret === m.fret) === true;
  const notes = markers.filter((m) => m.kind === "context" && m.tier !== "dimmed" && has(m));
  const start = notes.find((m) => m.role === "root") ?? notes[0];
  if (start !== undefined) return { string: start.string, fret: start.fret };
  return { string: rows[0]?.string ?? 1, fret: rows[0]?.cells[0]?.fret ?? 0 };
}

/** What a position is called: its note's own name, and the lens it is in when there are two; else the place. */
export function cellName(cell: GridCell, marker: MarkerVM | undefined, lens?: string): string {
  if (marker !== undefined) return lens === undefined ? marker.a11yLabel : `${marker.a11yLabel}, ${lens}`;
  return `String ${cell.string}, ${cell.fret === 0 ? "open" : `fret ${cell.fret}`}`;
}

/** Which way along the neck a key goes: 1 toward the bridge, -1 toward the nut, 0 for a key that does not. */
export function fretStep(neck: NeckVM, key: string): -1 | 0 | 1 {
  const step = STEPS[key];
  if (step === undefined) return 0;
  const [dx, dy] = step;
  // Lying down the frets change direction with the hand; upright the nut is on top whichever hand it is.
  const along = neck.orientation === "horizontal" ? (neck.handedness === "left" ? -dx : dx) : dy;
  return along < 0 ? -1 : along > 0 ? 1 : 0;
}

/**
 * A key pressed on the last fret in view, or the first, slides the window one
 * fret and lands on the fret that came into view, on the same string. `null`
 * when the key does not go that way, the cell is not at the edge, or the neck
 * ends there.
 */
export function edgePush(neck: NeckVM, frets: readonly number[], at: GridCell, key: string, maxFret = 24): { loFret: number; cell: GridCell } | null {
  const step = fretStep(neck, key);
  if (step === 0) return null;
  const { loFret, hiFret } = neck.frets;
  if (step > 0) return at.fret === frets[frets.length - 1] && hiFret < maxFret ? { loFret: loFret + 1, cell: { string: at.string, fret: hiFret + 1 } } : null;
  // With the open strings in the grid the lowest cell is the nut, and there is nothing below it.
  return loFret > 0 && frets[0] !== 0 && at.fret === frets[0] ? { loFret: loFret - 1, cell: { string: at.string, fret: loFret - 1 } } : null;
}

/** The first fret in view after a drag of `drag` pixels along the neck, on frets `fretPx` wide: the neck follows the finger. */
export function panTarget(neck: NeckVM, loFret: number, drag: number, fretPx: number): number {
  if (!(fretPx > 0)) return loFret;
  // Dragging toward the bridge pulls the lower frets into view: the same direction as a key toward the nut.
  const toward = neck.orientation === "horizontal" ? (neck.handedness === "left" ? -drag : drag) : drag;
  return Math.max(0, Math.round(loFret - toward / fretPx));
}
