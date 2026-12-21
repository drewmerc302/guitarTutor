import type { NeckVM } from "@gt/contracts";
import { neckSize } from "../../neck";

/** Pixels of a drawing. */
export interface DrawingSize {
  width: number;
  height: number;
}

/** The neck takes this much of the height of the window (04 section 1: at least 55%). */
export const NECK_SHARE = 0.55;

/** What is assumed of the window before it is measured. */
export const DEFAULT_WINDOW = { width: 1180, height: 820 } as const;

/** Pixels between strings below which a marker and its ring no longer fit. */
const LEAST_SPACING = 46;
/** Pixels above and below the strings: numerals, and the neck running on. */
const MARGINS = 64;

/**
 * Pixels of the drawing for a neck `width` pixels wide in a window
 * `windowHeight` high. It is as high as its share of the window, but never so
 * low that the strings come closer than a marker needs; along the neck it is as
 * long as the frets need, and longer than `width` when they would be too narrow.
 */
export function drawingSize(neck: NeckVM, width: number, windowHeight: number): DrawingSize {
  if (neck.orientation === "vertical") {
    // Upright, the neck runs down the window and the strings across it: they are squeezed to fit the width, but not past what a marker needs.
    const size = neckSize(neck, Math.ceil(NECK_SHARE * windowHeight));
    return { width: Math.max(LEAST_SPACING * neck.strings + MARGINS, Math.min(size.width, width)), height: size.height };
  }
  const size = neckSize(neck, width);
  return { width: size.width, height: Math.max(Math.ceil(NECK_SHARE * windowHeight), LEAST_SPACING * neck.strings + MARGINS) };
}
