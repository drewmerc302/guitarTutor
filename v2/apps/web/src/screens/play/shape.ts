import type { NeckVM } from "@gt/contracts";
import { fretsFor, neckHeight } from "../../neck";

/**
 * How Play draws its neck under the shape rule of 04 section 3 (J82, in
 * `neckHeight`): which frets it asks for, and how high it may draw it there.
 * These are the pixels of a window at the UI scale 1.
 */

/** The least a fret is drawn, so that a marker fits in it (`MIN_FRET_SPACE` of the neck's layout). */
const LEAST_FRET = 34;
/** The two ends of a drawing with the nut in it: the nut with the open strings, and the neck running on (the neck's layout). */
const ENDS = 98 + 28;
/** The most frets a neck has: a whole neck is judged by it until one is drawn. */
const MOST_NECK_FRETS = 24;
/** Asks the session for every fret of the neck: the camera's window is widened to the whole of it. */
const WHOLE = 99;

/**
 * The least length of a drawing of the whole neck, frets 0 to `last`. It is worked out from the spacing of a real neck,
 * whose last fret is narrower than the one drawn (`FRETS_TO_HALF` in the view-models): a marker fits sooner than this,
 * but the whole neck in a small window makes everything on it small.
 */
export function wholeLength(last: number = MOST_NECK_FRETS): number {
  const span = 1 - 2 ** (-last / 12);
  const narrowest = (2 ** (-(last - 1) / 12) - 2 ** (-last / 12)) / span;
  return Math.ceil(LEAST_FRET / narrowest + ENDS);
}

/**
 * The frets Play asks for in a drawing `width` pixels long (DX-09 as the owner
 * settled it, J82): the whole neck where it can be drawn in that width, within 4
 * to 1, with the strings at least as far apart as the window that follows the
 * music would have them; otherwise that window, as wide in frets as the width
 * gives (`fretsFor`). Under 4 to 1 the spacing depends on the drawing's length
 * alone, so a whole neck drawn in the width spaces its strings as the window
 * would: what decides is whether its narrowest fret still holds a marker there.
 */
export function playFrets(width: number, last: number = MOST_NECK_FRETS): number {
  return width >= wholeLength(last) ? WHOLE : fretsFor(width);
}

/** The most height of Play's neck in a drawing `width` pixels long: the shared rule (J82), for the frets Play asks for there. */
export function playMost(neck: NeckVM, width: number): number {
  const frets = playFrets(width);
  return neckHeight(neck, width, Number.MAX_SAFE_INTEGER, false, frets === WHOLE ? MOST_NECK_FRETS : frets);
}
