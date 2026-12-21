import type { NeckVM } from "@gt/contracts";
import { neckBox, neckSize } from "./layout";

/** How many times longer than high the board of a neck is at the least (04 section 3, "Shape"). */
export const NECK_SHAPE = { explore: 4, stage: 3 } as const;

/**
 * The largest size of a drawing across the neck (its height when it lies down,
 * its width when it is upright) that keeps the board `ratio` times as long as
 * it is across, for a drawing `length` pixels along the neck. The ratio is about
 * the board: first wire to last along, the outer edges of the strings across.
 * The fret numbers and the padding round the board are added to what it gives,
 * by the measures of the layout, so that the drawing is a little larger than
 * the board over the ratio. The drawing grows past `length` where the frets
 * would be too narrow, as it does in `neckSize`, and so does the answer.
 */
export function largestAcross(neck: NeckVM, length: number, ratio: number): number {
  const size = neckSize(neck, length);
  const box = neckBox(neck, size);
  const horizontal = neck.orientation === "horizontal";
  const board = horizontal ? box.w : box.h;
  const padding = horizontal ? size.height - box.h : size.width - box.w;
  return Math.floor(board / ratio) + padding;
}
