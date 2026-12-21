import type { NeckVM } from "@gt/contracts";
import { largestAcross, NECK_SHAPE, neckSize } from "../../neck";

/** Pixels of a drawing. */
export interface DrawingSize {
  width: number;
  height: number;
}

/** The neck takes this much of the height of the window (04 section 1: aiming at 55%), unless that would break its shape. */
export const NECK_SHARE = 0.55;

/** What is assumed of the window before it is measured. */
export const DEFAULT_WINDOW = { width: 1180, height: 820 } as const;

/** Pixels between strings below which a marker and its ring no longer fit. */
const LEAST_SPACING = 46;
/** Pixels above and below the strings: numerals, and the neck running on. */
const MARGINS = 64;

/** Pixels a fret is given at most before a wide neck shows another fret instead. */
const FRET_SPACE = 120;
/** What a horizontal drawing keeps at its ends besides the frets: the open strings and the nut at one, the neck running on at the other. */
const ENDS = 126;

/** How many frets a neck `width` pixels wide has room for, at `FRET_SPACE` pixels each. */
export function fretRoom(width: number): number {
  return Math.max(0, Math.floor((width - ENDS) / FRET_SPACE));
}

/**
 * Pixels of the drawing for a neck `width` pixels wide in a window
 * `windowHeight` high. It is as high as its share of the window, but never more
 * than the shape of a fretboard allows (04 section 3) and never so low that the
 * strings come closer than a marker needs: where the two conflict, the marker
 * wins. Along the neck it is as long as the frets need, and longer than `width`
 * when they would be too narrow.
 */
export function drawingSize(neck: NeckVM, width: number, windowHeight: number): DrawingSize {
  const least = LEAST_SPACING * neck.strings + MARGINS;
  if (neck.orientation === "vertical") {
    // Upright, the neck runs down the window and the strings across it: they are squeezed to fit the width, but not past what a marker needs.
    const length = Math.ceil(NECK_SHARE * windowHeight);
    const size = neckSize(neck, length);
    return { width: Math.max(least, Math.min(size.width, width, largestAcross(neck, length, NECK_SHAPE.explore))), height: size.height };
  }
  const size = neckSize(neck, width);
  return { width: size.width, height: Math.max(least, Math.min(Math.ceil(NECK_SHARE * windowHeight), largestAcross(neck, width, NECK_SHAPE.explore))) };
}
