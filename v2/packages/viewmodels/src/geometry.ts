import type { Handedness, NeckVM, Orientation, Point, Rect, Segment } from "@gt/contracts";
import { OPEN_COLUMN_WIDTH, PROPORTIONAL_FROM_FRETS } from "./constants.js";
import { nz } from "./util.js";

/**
 * The neck layout, derived from the `NeckVM` fields that determine it
 * (strings, fret window, orientation, handedness).
 *
 * Two neck coordinates describe a place on the board before orientation and
 * handedness are applied: `along` runs from the nut toward the bridge and
 * `across` from string 1 to the last string, both 0 to 1. A string `s` sits at
 * across `(s - 0.5) / strings`, so one string spacing is `1 / strings`.
 * `transform` then maps a neck coordinate pair into the unit box. A horizontal
 * neck has string 1 on top, and its nut on the left, or on the right for
 * handedness `left`. A vertical one reads like a chord box: nut on top, string 1
 * on the right, or on the left for handedness `left`.
 */
export interface Layout {
  strings: number;
  loFret: number;
  hiFret: number;
  proportional: boolean;
  orientation: Orientation;
  handedness: Handedness;
}

export function layoutOf(neck: Pick<NeckVM, "strings" | "frets" | "orientation" | "handedness">): Layout {
  const lo = Math.max(0, Math.floor(neck.frets.loFret));
  const hi = Math.max(lo, Math.floor(neck.frets.hiFret));
  return {
    strings: neck.strings,
    loFret: lo,
    hiFret: hi,
    proportional: hi - lo + 1 >= PROPORTIONAL_FROM_FRETS,
    orientation: neck.orientation,
    handedness: neck.handedness,
  };
}

/** True when the nut (and the open-string column) is in view. */
export function nutVisible(l: Layout): boolean {
  return l.loFret === 0;
}

/**
 * Distance of wire `n` from the nut: the equal-temperament position
 * `1 - 2^(-n/12)` of a unit scale length (the exact value the classic rule of
 * 18 approximates, so fret 12 is exactly half the scale length), or `n` when
 * spacing is uniform.
 */
function distance(l: Layout, n: number): number {
  return l.proportional ? 1 - 2 ** (-n / 12) : n;
}

/**
 * Along coordinate of fret wire `w`. With the nut in view the open column
 * takes the first `OPEN_COLUMN_WIDTH` and the frets share the rest; otherwise
 * the wire before the first visible fret sits at 0 and the last wire at 1.
 */
export function wireAlong(l: Layout, w: number): number {
  if (nutVisible(l)) {
    const extent = distance(l, Math.max(l.hiFret, 1));
    return OPEN_COLUMN_WIDTH + ((1 - OPEN_COLUMN_WIDTH) * distance(l, w)) / extent;
  }
  const origin = distance(l, l.loFret - 1);
  return (distance(l, w) - origin) / (distance(l, l.hiFret) - origin);
}

/** Along coordinate of the centre of fret `n`'s space; fret 0 is the centre of the open column. */
export function fretCentre(l: Layout, n: number): number {
  if (n <= 0) return wireAlong(l, 0) - OPEN_COLUMN_WIDTH / 2;
  return (wireAlong(l, n - 1) + wireAlong(l, n)) / 2;
}

/** Along coordinate of a fractional fret position (linear between fret centres). */
export function centreAt(l: Layout, f: number): number {
  const n = Math.max(0, Math.floor(f));
  const c0 = fretCentre(l, n);
  return c0 + (fretCentre(l, n + 1) - c0) * (f - n);
}

/** Across coordinate of a (possibly fractional) string position. */
export function acrossAt(l: Layout, stringPos: number): number {
  return (stringPos - 0.5) / l.strings;
}

/** Maps neck coordinates into the unit box. */
export function transform(l: Layout, along: number, across: number): Point {
  const left = l.handedness === "left";
  return l.orientation === "vertical"
    ? { x: nz(left ? across : 1 - across), y: nz(along) }
    : { x: nz(left ? 1 - along : along), y: nz(across) };
}

export function segment(l: Layout, along0: number, across0: number, along1: number, across1: number): Segment {
  return { from: transform(l, along0, across0), to: transform(l, along1, across1) };
}

export function rect(l: Layout, along0: number, along1: number, across0: number, across1: number): Rect {
  const p = transform(l, along0, across0);
  const q = transform(l, along1, across1);
  return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) };
}
