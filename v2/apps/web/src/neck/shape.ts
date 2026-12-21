import type { NeckVM } from "@gt/contracts";
import { neckBox, neckSize } from "./layout";

/**
 * How many times longer than the strings are apart a fret drawn is on average,
 * at the least (04 section 3, "Shape"). Measured per fret, it holds for a short
 * stretch and for the whole neck alike.
 */
export const FRET_SHAPE = { screen: 2, stage: 1.5 } as const;

/**
 * How many times longer than high the board is at the least: what the rule per
 * fret gives for the 10 frets of Play, kept as a floor so that a short stretch
 * of neck (6 frets in Explore) is no higher than it was.
 */
export const NECK_SHAPE = { screen: 4, stage: 3 } as const;

/** The two ends of the drawing, the nut with the open strings and the neck running on, count as a fret each. */
const ENDS_AS_FRETS = 2;

/** The frets drawn: from the nut, or from the wire before the first fret in view, to the last fret in view. */
export function fretsDrawn(neck: NeckVM): number {
  return Math.max(1, neck.frets.hiFret - neck.frets.loFret + (neck.nut === null ? 1 : 0));
}

/**
 * The largest size of a drawing across the neck (its height when it lies down,
 * its width when it is upright) for a drawing `length` pixels along the neck,
 * that keeps both rules of the shape: each fret drawn on average `FRET_SHAPE`
 * times as long as the strings are apart, and the board no less than
 * `NECK_SHAPE` times as long as high. Along, the board is the whole length of
 * the drawing, open strings and nut included, so that the answer is the same
 * with the nut in view or not; across, it is the outer edges of the strings'
 * lanes. The fret numbers and the padding over the strings are added to what it
 * gives. The drawing grows past `length` where the frets would be too narrow,
 * as it does in `neckSize`, and so does the answer, unless `grow` is false: then
 * it is measured on a drawing held to `length`.
 */
export function largestAcross(neck: NeckVM, length: number, kind: keyof typeof NECK_SHAPE, grow = true): number {
  const size = neckSize(neck, length);
  const box = neckBox(neck, size);
  const horizontal = neck.orientation === "horizontal";
  const along = grow ? (horizontal ? size.width : size.height) : length;
  const padding = horizontal ? size.height - box.h : size.width - box.w;
  const perFret = Math.floor((along * neck.strings) / ((fretsDrawn(neck) + ENDS_AS_FRETS) * FRET_SHAPE[kind]));
  const whole = Math.floor(along / NECK_SHAPE[kind]);
  return Math.min(perFret, whole) + padding;
}
