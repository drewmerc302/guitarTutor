import type { NeckVM } from "@gt/contracts";
import { largestAcross, neckSize } from "../../neck";

/** Pixels of a drawing. */
export interface DrawingSize {
  width: number;
  height: number;
}

/** The neck takes this much of the height of the window (04 section 1: aiming at 55%), unless that would break its shape. */
export const NECK_SHARE = 0.55;

/** Pixels between strings: at least 26 and at most 46 (CX-03); an upright neck, a setting of its own, keeps them 46 apart as it always had. */
const LEAST_SPACING = 26;
const MOST_SPACING = 46;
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
 * when they would be too narrow, unless it is to `fit` the width (on a desk, 04
 * section 3: the whole neck with no scrolling sideways); then the frets at the
 * high end may be narrower than a marker, which keeps its size.
 */
export function drawingSize(neck: NeckVM, width: number, windowHeight: number, fit = false): DrawingSize {
  const least = LEAST_SPACING * neck.strings + MARGINS;
  const most = MOST_SPACING * neck.strings + MARGINS;
  if (neck.orientation === "vertical") {
    const upright = MOST_SPACING * neck.strings + MARGINS;
    // Upright, the neck runs down the window and the strings across it: they are squeezed to fit the width, but not past what a marker needs.
    const length = Math.ceil(NECK_SHARE * windowHeight);
    const size = neckSize(neck, length);
    return { width: Math.max(upright, Math.min(size.width, width, largestAcross(neck, length, "screen"))), height: size.height };
  }
  const along = fit ? width : neckSize(neck, width).width;
  return { width: along, height: Math.max(least, Math.min(Math.ceil(NECK_SHARE * windowHeight), largestAcross(neck, width, "screen", !fit), most)) };
}
