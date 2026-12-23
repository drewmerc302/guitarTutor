import type { NeckVM } from "@gt/contracts";
import { leastAcross } from "./layout";
import { largestAcross } from "./shape";

/**
 * Pixels between two strings (CX-03, 04 section 3.1): at least 26, at most 46, as the room left over allows. These are
 * the pixels of a window at the UI scale 1; a caller on a larger window works in those pixels and draws the result
 * S times as large (`NeckView`'s `scale`). Below 30 the markers shrink with the spacing (`markerScale`).
 */
export const LEAST_SPACING = 26;
export const MOST_SPACING = 46;
/** Pixels above and below the strings: the fret numbers, and the room for a ring on the outer strings. */
const MARGINS = 64;

/**
 * The least height of a neck of `strings` strings: the strings 26 apart; on a short window (`short`, under 720 px tall,
 * J78) 20 apart, with the room round them closed to what the rings and the fret numbers need.
 */
export const leastHeight = (strings: number, short = false): number => (short ? leastAcross(strings, true) : LEAST_SPACING * strings + MARGINS);

/** The most height of a neck of `strings` strings: the strings 46 apart, however much room there is. */
export const mostHeight = (strings: number): number => MOST_SPACING * strings + MARGINS;

/** The frets the camera shows (04 section 3, "Camera"); more for a moment where notes sounding together need it, which does not change the height. */
const CAMERA_FRETS = 10;

/**
 * A neck for the same drawing in every window of frets: the shape is measured on
 * the whole length of the drawing, which does not change with the nut, and the
 * nut in view with no open column fixes the least length a drawing grows to, so
 * that nothing changes when the camera goes to a window without it.
 */
function reference(neck: NeckVM, frets: number): NeckVM {
  return { ...neck, frets: { loFret: 0, hiFret: frets }, nut: neck.nut ?? { kind: "nut", line: { from: { x: 0, y: 0 }, to: { x: 0, y: 1 } } }, openColumn: { x: 0, y: 0, w: 0, h: 0 } };
}

/**
 * The height of the drawing of a neck in Play and in Practice: as high as the room there is,
 * but never higher than the shape of a fretboard allows (the board at least 4
 * times as long as high for any number of frets, J82; in Stage 3 times, and each
 * fret 1.5 times as long as the strings are apart, 04 section 3), never with the
 * strings further apart than 46 pixels and never closer than 26 (CX-03). Height
 * left over stays blank: it never pulls the strings apart.
 * It depends on the room and on how many strings there are, not on which frets
 * the camera shows, so that it is one height for a whole piece. An upright neck
 * (a setting of its own) takes the room. `frets` is how many frets the window
 * is wide (10 unless the neck is widened with the room, CX-09): Stage's rule per
 * fret counts them, and so does the length a drawing of many frets grows to.
 */
export function neckHeight(neck: NeckVM, width: number, room: number, stage: boolean, frets: number = CAMERA_FRETS): number {
  const least = leastHeight(neck.strings);
  if (neck.orientation !== "horizontal") return Math.max(least, room);
  const shape = largestAcross(reference(neck, frets), width, stage ? "stage" : "screen");
  // Stage keeps the height its own shape gives it: the 46 px between the strings is the most of the normal view.
  return Math.max(least, Math.min(room, shape, stage ? Number.POSITIVE_INFINITY : mostHeight(neck.strings)));
}

/** Pixels across an upright neck at the least: strings 46 apart (a marker and its ring), the fret numbers and the padding. */
export const uprightLeast = (strings: number): number => 46 * strings + 56;

/**
 * The length of an upright neck on Play: what the camera's 10 frets need for a
 * marker in each (34 pixels, `MIN_FRET_SPACE` in layout.ts), 98 to the nut and
 * 28 past the last fret; the same for the whole piece, wherever the camera is
 * (a wider window of frets for a moment is drawn in the same length).
 */
export const uprightLength = (): number => CAMERA_FRETS * 34 + 98 + 28;
