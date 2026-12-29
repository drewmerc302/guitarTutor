import type { FretWindow } from "@gt/contracts";
import { MOST_SPACING } from "./height";

/** The frets the camera's plan shows (`CAMERA_FRETS` of the engine's follow camera): the least the neck of Play shows. */
export const BASE_FRETS = 10;
/** The most the neck of Play shows, however wide the window. */
export const MOST_FRETS = 18;

/** Pixels a fret is given for each pixel of the string spacing at its widest: 2.5 strings apart, as long as the fret was at 46 px before the neck grew. */
const FRET_PER_SPACING = 2.5;

/**
 * How many frets the neck of Play shows in a drawing `width` pixels along it,
 * counted in the pixels of a window at the UI scale 1 (CX-09): 10 up to 1150,
 * a fret more for every 115, and 18 at the most. Each fret is then about as long as it was
 * with 10 frets at 46 px between the strings, so that a wider window shows more
 * of the neck instead of longer frets, where the shape rule allows.
 */
export function fretsFor(width: number): number {
  return Math.max(BASE_FRETS, Math.min(MOST_FRETS, Math.floor(width / (FRET_PER_SPACING * MOST_SPACING))));
}

/**
 * A window that starts at the first fret, from the nut on. The board is drawn in the same place either way (the nut
 * and the open strings stand in the blank end of the drawing), but only from fret 0 on is the nut drawn as a nut, and
 * an open string seen to be behind it.
 */
export const fromNut = (win: FretWindow): FretWindow => (win.loFret === 1 ? { loFret: 0, hiFret: win.hiFret } : win);

/**
 * The camera's window made `frets` frets wide, within a neck of `last` frets:
 * the extra frets are added evenly on both sides, and what a side of the neck
 * has no room for goes on the other. A window that is as wide already, or wider
 * (notes sounding together that need more), is left as it is, so every fretted
 * note is in view when it starts and the window moves exactly when the camera's
 * plan does.
 */
export function widen(win: FretWindow, frets: number, last: number): FretWindow {
  const have = win.hiFret - win.loFret + 1;
  if (frets <= have) return win;
  const wanted = Math.min(frets, last + 1);
  const lo = Math.max(0, win.loFret - Math.floor((wanted - have) / 2));
  const hi = Math.min(last, lo + wanted - 1);
  return { loFret: Math.max(0, hi - wanted + 1), hiFret: hi };
}
