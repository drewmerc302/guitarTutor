import type { NeckVM } from "@gt/contracts";
import { largestAcross } from "./shape";

/** Pixels between two strings below which a marker and its ring no longer fit (the least height of six strings is 280). */
const LEAST_SPACING = 43;
/** Pixels above and below the strings: the fret numbers, and the room for a ring on the outer strings. */
const MARGINS = 65;

/** The least height of a neck of `strings` strings that keeps the markers their size. */
export const leastHeight = (strings: number): number => LEAST_SPACING * (strings - 1) + MARGINS;

/** The frets the camera shows (04 section 3, "Camera"); more for a moment where notes sounding together need it, which does not change the height. */
const CAMERA_FRETS = 10;

/**
 * A neck for the same drawing in every window of frets: the shape is measured on
 * the whole length of the drawing, which does not change with the nut, and the
 * nut in view with no open column fixes the least length a drawing grows to, so
 * that nothing changes when the camera goes to a window without it.
 */
function reference(neck: NeckVM): NeckVM {
  return { ...neck, frets: { loFret: 0, hiFret: CAMERA_FRETS }, nut: neck.nut ?? { kind: "nut", line: { from: { x: 0, y: 0 }, to: { x: 0, y: 1 } } }, openColumn: { x: 0, y: 0, w: 0, h: 0 } };
}

/**
 * The height of the drawing of a neck in Play and in Practice: as high as the room there is,
 * but never higher than the shape of a fretboard allows (each of the camera's
 * 10 frets twice as long as the strings are apart, 1.5 times in Stage: the
 * board 4 times as long as high, in Stage 3 times, 04 section 3), and never lower than the markers need.
 * It depends on the room and on how many strings there are, not on which frets
 * the camera shows, so that it is one height for a whole piece. An upright neck
 * (a setting of its own) takes the room.
 */
export function neckHeight(neck: NeckVM, width: number, room: number, stage: boolean): number {
  const least = leastHeight(neck.strings);
  if (neck.orientation !== "horizontal") return Math.max(least, room);
  const shape = largestAcross(reference(neck), width, stage ? "stage" : "screen");
  return Math.max(least, Math.min(room, shape));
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
