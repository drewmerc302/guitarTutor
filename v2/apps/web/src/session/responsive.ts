import type { LayoutClass } from "./types";

/** Under this many CSS pixels across a touch screen is not laid out (CX-07); a desktop window is laid out at this width at the least. */
export const NARROW = 600;
/** Under this many CSS pixels high the short-window notice shows (CX-08). */
export const SHORT = 450;

/**
 * The layout class of a window (04 sections 3 and 3.1). A touch screen under 600 px wide is `narrow`, by its real width:
 * enlarged text does not make it so. A window with a mouse is never narrow, however far the browser is zoomed in: it is
 * laid out at 600 px at the least and the page scrolls sideways. Past that, enlarged text (`textScale`) takes the class of a
 * narrower window, and a low window that is wider than it is high is `hand-landscape`.
 */
export function layoutOf(width: number, height: number, textScale = 1, touch = true): LayoutClass {
  if (width < NARROW && touch) return "narrow";
  const across = Math.max(width, NARROW);
  const text = across / Math.max(1, textScale);
  if (height < 500 && text > height) return "hand-landscape";
  return text >= 1280 ? "desk" : "stand";
}
