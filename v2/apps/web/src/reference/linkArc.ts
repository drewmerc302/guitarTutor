/* eslint-disable @typescript-eslint/no-unused-vars -- commit A stubs, replaced in commit B */
import type { Point } from "@gt/contracts";

/** How long a link arc is drawn after its marker first appears, in wall-clock milliseconds (02 section 5.2). */
export const LINK_ARC_MS = 120;

export type LinkVia = "hammer" | "pull" | "slide";

/** True while the arc should be drawn: always without a clock, else for `LINK_ARC_MS` after first sight. */
export function linkArcVisible(_firstSeenMs: number | undefined, _nowMs: number | undefined): boolean {
  throw new Error("not implemented");
}

/**
 * Updates `seen` for this frame: records `nowMs` for each key not yet there and
 * forgets keys that are no longer linked, so a marker that comes back starts a new window.
 */
export function trackFirstSeen(_seen: Map<string, number>, _linkedKeys: readonly string[], _nowMs: number | undefined): void {
  throw new Error("not implemented");
}

export interface LinkArcShape {
  /** SVG path data from `from` to `to`. */
  path: string;
  /** Text drawn at `labelAt` (H or P); null for a slide, which is told apart by its straight line. */
  label: string | null;
  labelAt: Point;
  /** True when the path is a straight line (a slide). */
  straight: boolean;
}

export function linkArcShape(_from: Point, _to: Point, _via: LinkVia): LinkArcShape {
  throw new Error("not implemented");
}
