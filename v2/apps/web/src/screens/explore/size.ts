import type { NeckVM } from "@gt/contracts";
import { largestAcross, leastHeight, mostHeight, MOST_SPACING as NECK_MOST_SPACING, NECK_SHAPE, neckSize } from "../../neck";

/** Pixels of a drawing. */
export interface DrawingSize {
  width: number;
  height: number;
}

/**
 * The shape of the neck in Explore: the shared rule of the neck (src/neck, 04 section 3, "Shape", ledger J82):
 * - `BOARD_RATIO`: the board is at least this many times as long as it is high, for any number of frets: along, the
 *   whole length of the drawing; across, the outer edges of the strings' lanes.
 * - `MOST_SPACING`: the strings are never further apart than this, in the pixels of the UI scale 1 (46 x S).
 * Height that is left over stays empty: it never pulls the strings apart.
 */
export const BOARD_RATIO = NECK_SHAPE.screen;
export const MOST_SPACING = NECK_MOST_SPACING;

/** Pixels of a fret on average from which the frame shows the whole neck (DX-06); below, frets 0 to 12 and a pager. */
export const WHOLE_FRET_PX = 44;
/** How many frets wide the whole neck is drawn, the open strings' column included (as the mocks measured it). */
const WHOLE_ACROSS = 24.8;
/** The frets of the two frames: the whole neck, and a page of it. */
export const WHOLE_FRETS = 24;
export const PAGE_FRETS = 12;
/** The two pages of a frame of 12: where each starts. */
export const PAGES = [0, 12] as const;
export type Page = (typeof PAGES)[number];

/** Pixels above and below the strings: the fret numbers, and the room for a ring on the outer strings. */
const MARGINS = 64;
/** Under this many pixels of window height the strings may come closer than 26 px, down to 20 (CX-03, J78). */
export const SHORT_WINDOW = 720;

/** Frets the frame shows for a neck box `across` pixels wide on the screen: the whole neck where a fret can be 44 px on average, else 12 (DX-06). */
export function frameFrets(across: number): number {
  return across / WHOLE_ACROSS >= WHOLE_FRET_PX ? WHOLE_FRETS : PAGE_FRETS;
}

/** The page of a frame of 12 that a window of frets is on: the one its middle is in. */
export function pageOf(loFret: number, hiFret: number): Page {
  return (loFret + hiFret) / 2 > PAGE_FRETS ? 12 : 0;
}

/**
 * The most height of the drawing of a horizontal neck `width` pixels long, by the shape rule and the spacing cap. It
 * depends on the width alone, not on the frets in view nor on the lens, so that every mode has one box (DX-06).
 */
export function shapeHeight(strings: number, width: number): number {
  return Math.min(Math.floor(width / BOARD_RATIO) + MARGINS, mostHeight(strings));
}

/**
 * Pixels of the drawing of the neck in Explore's frame (DX-06), in the pixels of the UI scale 1: as long as the box is
 * wide (`width`), and as high as the room under it allows (`room`, the height of the window less the rows over and
 * under the neck), but never higher than the shape of a fretboard (`shapeHeight`) and never so low that the strings come
 * closer than a marker needs: 26 px, or 20 on a short window (`short`). Where the two conflict, the marker wins.
 *
 * An upright neck (a setting of its own) runs down the window as it always did, its strings 46 apart.
 */
export function frameSize(neck: NeckVM, width: number, room: number, short = false): DrawingSize {
  if (neck.orientation === "vertical") {
    const upright = 46 * neck.strings + MARGINS;
    const length = Math.max(1, Math.floor(room));
    const size = neckSize(neck, length);
    return { width: Math.max(upright, Math.min(size.width, width, largestAcross(neck, length, "screen"))), height: size.height };
  }
  const least = leastHeight(neck.strings, short);
  return { width, height: Math.max(least, Math.min(Math.floor(room), shapeHeight(neck.strings, width))) };
}
