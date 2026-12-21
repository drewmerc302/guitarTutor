import type { LayoutClass } from "./types";

/**
 * The layout class of a window (04 section 3). The spec leaves two cases open:
 * 600 to 899 px wide is taken as Stand, and a narrow window that is also low
 * is Hand unless it is wider than it is high.
 */
export function layoutOf(width: number, height: number): LayoutClass {
  if (height < 500 && width > height) return "hand-landscape";
  if (width < 600) return "hand";
  return width >= 1280 ? "desk" : "stand";
}
