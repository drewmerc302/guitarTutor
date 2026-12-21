import type { NeckVM, Point, Segment } from "@gt/contracts";
import type { Box, Size } from "../reference/geometry";

/** Smallest marker sizes, as radii in pixels: 28 px across for the context layer, 36 px for a sounding note. */
export const MIN_CONTEXT_RADIUS = 14;
export const MIN_ACTIVE_RADIUS = 18;

export interface MarkerRadii {
  context: number;
  active: number;
}

/**
 * The drawing for `length` pixels along the neck: across the strings it is as
 * deep as the strings need, and along the neck it grows past `length` when the
 * narrowest fret would not fit a marker. Markers never shrink below their
 * minimum to fit.
 */
export function neckSize(neck: NeckVM, length: number): Size {
  throw new Error(`not implemented: ${neck.strings} ${length}`);
}

/** The board inside the drawing: what is left after the margins for numerals, open strings and the neck running on. */
export function neckBox(neck: NeckVM, size: Size): Box {
  throw new Error(`not implemented: ${neck.strings} ${size.width}`);
}

/** Pixels between two strings. */
export function stringSpacing(neck: NeckVM, box: Box): number {
  throw new Error(`not implemented: ${neck.strings} ${box.w}`);
}

export function markerRadii(neck: NeckVM, box: Box): MarkerRadii {
  throw new Error(`not implemented: ${neck.strings} ${box.w}`);
}

/** Line weight of a string: 1.2 px for the first to 2.9 px for the last. */
export function stringWeight(string: number, strings: number): number {
  throw new Error(`not implemented: ${string} ${strings}`);
}

/**
 * A string in pixels, through the deflection point when it is bent, and run on
 * to the edge of the drawing wherever the neck goes on (everywhere but at the
 * nut or capo).
 */
export function stringPoints(neck: NeckVM, line: Segment, deflection: Point | undefined, box: Box, size: Size): Point[] {
  throw new Error(`not implemented: ${neck.strings} ${line.from.x} ${deflection?.x} ${box.w} ${size.width}`);
}

/** Size of a label of `chars` characters in wood type on a disc of `radius`. */
export function labelPx(radius: number, chars: number): number {
  throw new Error(`not implemented: ${radius} ${chars}`);
}

/**
 * Where a bend's amount is set: in the gap between two rows of discs beside
 * the ghost target, which nothing else uses, so it never covers a label and it
 * does not move with the bend. On a vertical neck the gap is the one past the
 * target, away from the fretted note.
 */
export function amountPlace(neck: NeckVM, box: Box, ghost: Point, origin: Point): { at: Point; px: number } {
  throw new Error(`not implemented: ${neck.strings} ${box.w} ${ghost.x} ${origin.x}`);
}
