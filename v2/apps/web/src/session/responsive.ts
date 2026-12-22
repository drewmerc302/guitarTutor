import type { LayoutClass } from "./types";

/** Under this many CSS pixels across the app is not laid out (CX-07). */
export const NARROW = 600;
/** Under this many CSS pixels high the short-window notice shows (CX-08). */
export const SHORT = 450;

/**
 * The layout class of a window (04 sections 3 and 3.1). A window under 600 px wide is `narrow`, by its real width:
 * enlarged text does not make it so. Past that, enlarged text (`textScale`) takes the class of a narrower window,
 * and a low window that is wider than it is high is `hand-landscape`.
 */
export function layoutOf(width: number, height: number, textScale = 1): LayoutClass {
  if (width < NARROW) return "narrow";
  const text = width / Math.max(1, textScale);
  if (height < 500 && text > height) return "hand-landscape";
  return text >= 1280 ? "desk" : "stand";
}
