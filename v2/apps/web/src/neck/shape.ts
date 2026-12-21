import type { NeckVM } from "@gt/contracts";
import { neckBox, neckSize } from "./layout";

/** How many times longer than high the board of a neck is at the least (04 section 3, "Shape"). */
export const NECK_SHAPE = { screen: 4, stage: 3 } as const;

/**
 * The largest size of a drawing across the neck (its height when it lies down,
 * its width when it is upright) that keeps the board `ratio` times as long as
 * it is across, for a drawing `length` pixels along the neck. Along, the board
 * is the whole length of the drawing, open strings and nut included (04
 * section 3: "first to last wire drawn or the edge of the drawing"), so that
 * the answer is the same with the nut in view or not; across, it is the outer
 * edges of the strings. The fret numbers and the padding over the strings are
 * added to what it gives. The drawing grows past `length` where the frets would
 * be too narrow, as it does in `neckSize`, and so does the answer.
 */
/** How many times longer than the strings are apart a fret drawn is on average, at the least (04 section 3, "Shape"). */
export const FRET_SHAPE = { screen: 2, stage: 1.5 } as const;

/** The frets drawn: to be written. */
export function fretsDrawn(neck: NeckVM): number {
  return neck.frets.hiFret - neck.frets.loFret;
}

export function largestAcross(neck: NeckVM, length: number, kind: keyof typeof NECK_SHAPE, grow = true): number {
  const ratio = NECK_SHAPE[kind];
  void grow;
  const size = neckSize(neck, length);
  const box = neckBox(neck, size);
  const horizontal = neck.orientation === "horizontal";
  const along = horizontal ? size.width : size.height;
  const padding = horizontal ? size.height - box.h : size.width - box.w;
  return Math.floor(along / ratio) + padding;
}
