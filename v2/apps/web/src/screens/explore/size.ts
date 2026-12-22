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

/**
 * What a window gave the neck before the UI scale and the panel beside it: the rail (248 px) and the margins. A neck in a
 * window this wide has always shown at least as many frets as `fretRoom` says of the width that was left (CX-09).
 */
const BEFORE_THE_PANEL = 304;
/** The most frets the shape rule fits: each fret twice as long as the strings are apart (04 section 3), the strings at their least. */
const FRET_LEAST = 2 * LEAST_SPACING;

/**
 * How many frets a neck `width` pixels wide has room for, at `FRET_SPACE` pixels each. A large window shows no fewer
 * than it did before the scale and the panel took their share of its width (`across` is its width, in pixels): the
 * frets then run shorter, down to twice the least spacing between the strings, and the strings come closer to fit them
 * (`drawingSize`), never past the least a marker needs.
 */
export function fretRoom(width: number, across = 0): number {
  const room = Math.max(0, Math.floor((width - ENDS) / FRET_SPACE));
  const wanted = Math.max(0, Math.floor((across - BEFORE_THE_PANEL - ENDS) / FRET_SPACE));
  return Math.max(room, Math.min(wanted, Math.floor((width - ENDS) / FRET_LEAST)));
}

/**
 * Pixels of the drawing for a neck `width` pixels wide in a window
 * `windowHeight` high. It is as high as the room the screen has left for it (`left`, the height of the window less
 * everything else on the first screen) or else as its share of the window, but never more
 * than the shape of a fretboard allows (04 section 3) and never so low that the
 * strings come closer than a marker needs: where the two conflict, the marker
 * wins. Along the neck it is as long as the frets need, and longer than `width`
 * when they would be too narrow, unless it is to `fit` the width (on a desk, 04
 * section 3: the whole neck with no scrolling sideways); then the frets at the
 * high end may be narrower than a marker, which keeps its size.
 */
export function drawingSize(neck: NeckVM, width: number, windowHeight: number, fit = false, left?: number): DrawingSize {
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
  const share = left === undefined ? Math.ceil(NECK_SHARE * windowHeight) : Math.floor(left);
  return { width: along, height: Math.max(least, Math.min(share, largestAcross(neck, width, "screen", !fit), most)) };
}
