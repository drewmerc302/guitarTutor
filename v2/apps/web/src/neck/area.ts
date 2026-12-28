import type { NeckVM, Point } from "@gt/contracts";
import type { Box } from "../reference/geometry";
import { nutLast } from "./layout";

/**
 * How the cells of a position are shown. `outline`: their own shape, with a line
 * round it, for a scale, which fills them. `band`: every string over the frets
 * they span, with no line, for an arpeggio, whose few notes leave them in pieces.
 */
export type AreaForm = "outline" | "band";

/** Half of what the nut and a capo cover along the neck. */
export const NUT_HALF = { nut: 5, capo: 9 } as const;

/**
 * What to draw on the fingerboard for the cells of a position, given as
 * polygons in the pixels of the drawing. It starts at the face of the nut or
 * capo, `nut` being its middle (`null` out of view): an open string stands
 * behind it, as on a chord diagram, and has no cell of its own.
 */
export function shapeArea(polygons: readonly (readonly Point[])[], form: AreaForm, neck: NeckVM, box: Box, nut: Point | null): Point[][] {
  const lying = neck.orientation === "horizontal";
  const along = (p: Point): number => (lying ? p.x : p.y);
  const at = (p: Point, a: number): Point => (lying ? { x: a, y: p.y } : { x: p.x, y: a });
  const half = neck.nut === null ? 0 : NUT_HALF[neck.nut.kind];
  const onBoard = (a: number): number => (nut === null ? a : nutLast(neck) ? Math.min(a, along(nut) - half) : Math.max(a, along(nut) + half));
  const fretted = polygons
    .map((poly) => poly.map((p) => at(p, onBoard(along(p)))))
    .filter((poly) => Math.max(...poly.map(along)) - Math.min(...poly.map(along)) > 0.5);
  if (form === "outline" || fretted.length === 0) return fretted;
  const [start, end] = lying ? [box.x, box.x + box.w] : [box.y, box.y + box.h];
  const all = fretted.flat().map(along);
  const from = Math.max(start, Math.min(...all));
  const to = Math.min(end, Math.max(...all));
  if (to <= from) return [];
  return lying
    ? [[{ x: from, y: box.y }, { x: to, y: box.y }, { x: to, y: box.y + box.h }, { x: from, y: box.y + box.h }]]
    : [[{ x: box.x, y: from }, { x: box.x + box.w, y: from }, { x: box.x + box.w, y: to }, { x: box.x, y: to }]];
}

/** One box of a map of several, in the pixels of the drawing: its number and name, and where they stand above the neck. */
export interface MapLabel {
  text: string;
  at: Point;
  px: number;
}

/** About how wide a letter of the display face is, in its size. */
const LETTER = 0.5;

/**
 * The numbers of the boxes of a map, each over the middle of what is seen of its box, in the margin beside the first
 * string: `areas` are their outlines as drawn, by box. The current one has its name too, where that is clear of the
 * others and the neck lies across; one that is out of view has none.
 */
export function mapLabels(boxes: readonly { number: number; label: string; current: boolean }[], areas: readonly (readonly (readonly Point[])[])[], neck: NeckVM, box: Box, width: number): (MapLabel | null)[] {
  const lying = neck.orientation === "horizontal";
  const [start, end] = lying ? [box.x, box.x + box.w] : [box.y, box.y + box.h];
  const middles = areas.map((area) => {
    const all = area.flat().map((p) => Math.min(end, Math.max(start, lying ? p.x : p.y)));
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    return all.length === 0 || hi - lo < 1 ? null : (lo + hi) / 2;
  });
  // The margin without the fret numbers: over the strings, or on the narrower side of an upright neck.
  const right = width - box.x - box.w;
  const room = lying ? box.y : Math.min(box.x, right);
  const px = Math.min(17, room * 0.85);
  const across = lying ? room / 2 - 1 : box.x <= right ? room / 2 : width - room / 2;
  return boxes.map((b, i) => {
    const mid = middles[i];
    if (mid === null || mid === undefined) return null;
    const named = `${String(b.number)} ${b.label}`;
    const half = (named.length * LETTER * px) / 2;
    const clear = middles.every((m, j) => j === i || m === null || Math.abs(m - mid) > half + px) && mid - half > 0 && mid + half < width;
    return { text: b.current && lying && clear ? named : String(b.number), at: lying ? { x: mid, y: across } : { x: across, y: mid }, px };
  });
}
