import type { NeckVM } from "@gt/contracts";
import { largestAcross, NECK_SHAPE } from "../../neck";

/** Pixels between two strings below which a marker and its ring no longer fit (the least height of six strings is 280). */
const LEAST_SPACING = 43;
/** Pixels above and below the strings: the fret numbers, and the room for a ring on the outer strings. */
const MARGINS = 65;

/** The least height of a neck of `strings` strings that keeps the markers their size. */
export const leastHeight = (strings: number): number => LEAST_SPACING * (strings - 1) + MARGINS;

/**
 * A neck for the same board in every window of frets: with the nut in view (the
 * widest margin at its end, no open column) so that the answer does not change
 * when the camera goes to a window without it. It is a little lower than the
 * shape needs where the nut is out of view, never higher.
 */
function reference(neck: NeckVM): NeckVM {
  return { ...neck, nut: neck.nut ?? { kind: "nut", line: { from: { x: 0, y: 0 }, to: { x: 0, y: 1 } } }, openColumn: { x: 0, y: 0, w: 0, h: 0 } };
}

/**
 * The height of the drawing of a neck on Play: as high as the room there is,
 * but never higher than the board of a fretboard allows (4 times as long as
 * high, in Stage 3 times, 04 section 3), and never lower than the markers need.
 * It depends on the room and on how many strings there are, not on which frets
 * the camera shows, so that it is one height for a whole piece. An upright neck
 * (a setting of its own) takes the room.
 */
export function neckHeight(neck: NeckVM, width: number, room: number, stage: boolean): number {
  const least = leastHeight(neck.strings);
  if (neck.orientation !== "horizontal") return Math.max(least, room);
  const shape = largestAcross(reference(neck), width, stage ? NECK_SHAPE.stage : NECK_SHAPE.screen);
  return Math.max(least, Math.min(room, shape));
}
