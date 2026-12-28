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
