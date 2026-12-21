import type { NeckVM } from "@gt/contracts";

/** How many times longer than high the board of a neck is at the least (04 section 3, "Shape"). */
export const NECK_SHAPE = { explore: 4, stage: 3 } as const;

/**
 * The largest size of a drawing across the neck (its height when it lies down,
 * its width when it is upright) that keeps the board `ratio` times as long as
 * it is across, for a drawing `length` pixels along the neck.
 */
export function largestAcross(_neck: NeckVM, _length: number, _ratio: number): number {
  return 0;
}
