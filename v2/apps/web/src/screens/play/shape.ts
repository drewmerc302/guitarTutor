import { fretsFor, leastHeight, MOST_SPACING } from "../../neck";

/**
 * The shape of Play's neck (04 section 3 "Shape", ledger J82): the board at
 * least 4 times as long as it is high, for any number of frets, and the strings
 * at most 46 px apart (times S). Height that is left over stays blank. These
 * are the pixels of a window at the UI scale 1.
 */

/** How many times longer than high the board is at the least. */
export const BOARD_SHAPE = 4;
/** Pixels above and below the strings: the fret numbers and the room for a ring on the outer strings (`MARGINS` of the neck's height rule). */
const MARGINS = 64;
/** The least a fret is drawn, so that a marker fits in it (`MIN_FRET_SPACE` of the neck's layout). */
const LEAST_FRET = 34;
/** The two ends of a drawing with the nut in it: the nut with the open strings, and the neck running on (the neck's layout). */
const ENDS = 98 + 28;
/** The most frets a neck has: a whole neck is judged by it until one is drawn. */
export const MOST_NECK_FRETS = 24;
/** Asks the session for every fret of the neck: the camera's window is widened to the whole of it. */
export const WHOLE = 99;

/** Pixels between the strings of a board `along` pixels long: as far apart as 4 to 1 allows, and no more than 46. */
export const spacingFor = (along: number, strings: number): number => Math.min(MOST_SPACING, Math.floor(along / BOARD_SHAPE) / strings);

/** The height of the drawing of a board `along` pixels long, at the largest spacing the shape allows. */
export const shapeHeight = (along: number, strings: number): number => Math.floor(spacingFor(along, strings) * strings) + MARGINS;

/** Spacing between strings, in pixels, from which the neck draws its markers at their full size (`FULL_MARKER_SPACING` of the neck's layout). */
const FULL_MARKERS = 30;

/**
 * The height to draw a neck that `height` would draw with its strings 26 to 30 px apart: just under 26 apart. There
 * the neck draws its markers neither tight (J78) nor at their full size, and the ring of a sounding note runs over
 * its neighbors (found at 1000 x 510 with a mouse, where the compact chrome left the strings 27 px apart). Any other
 * height is kept.
 */
export function crowded(height: number, strings: number): number {
  const tight = leastHeight(strings) - 1;
  return height > tight && height < FULL_MARKERS * strings + MARGINS ? tight : height;
}

/**
 * The least length of a drawing of the whole neck, frets 0 to `last`, with no fret narrower than a marker needs: the
 * frets are spaced by equal temperament, so the last is the narrowest.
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
