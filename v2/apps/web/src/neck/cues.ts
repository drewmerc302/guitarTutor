import type { Point } from "@gt/contracts";
import { fmt } from "../reference/geometry";
import { linkArcShape, type LinkVia } from "../reference/linkArc";
import type { MarkerRadii } from "./layout";

/** Length of the note-on pulse in wall-clock milliseconds. */
export const PULSE_MS = 120;
export const PULSE_FROM = 1.15;

/** Scale of a sounding marker: 1.15 when first seen, 1.0 from 120 ms on, and 1 without a clock. */
export function pulseScale(firstSeenMs: number | undefined, nowMs: number | undefined): number {
  if (firstSeenMs === undefined || nowMs === undefined) return 1;
  const left = 1 - Math.max(0, nowMs - firstSeenMs) / PULSE_MS;
  return left <= 0 ? 1 : 1 + (PULSE_FROM - 1) * left;
}

export interface LinkCue {
  path: string;
  /** SVG `points` of the arrow head of a slide, else null. */
  head: string | null;
  /** H or P, else null. */
  label: string | null;
  labelAt: Point;
}

/** Clear paper between a cue and the disc it points at. */
const CLEAR = 5;

/**
 * The cue from the previous note to the one it leads to, in pixels. A hammer-on
 * or pull-off is an arc that starts and ends at the edge of the discs and stays
 * inside the gap between two strings (`spacing` apart); a slide is a straight
 * arrow along the string that stops at the marker.
 */
export function linkCue(from: Point, to: Point, via: LinkVia, radii: MarkerRadii, spacing: number): LinkCue {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const u = len < 1e-6 ? { x: 1, y: 0 } : { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
  if (via === "slide") {
    const stop = Math.min(len, radii.active + CLEAR + 8);
    const shape = linkArcShape(from, { x: to.x - u.x * stop, y: to.y - u.y * stop }, via);
    return { path: shape.path, head: shape.head, label: null, labelAt: shape.labelAt };
  }
  // The arc lies on the side toward string 1: above a horizontal neck, left of a vertical one.
  const n = Math.abs(u.x) >= Math.abs(u.y) ? { x: 0, y: -1 } : { x: -1, y: 0 };
  // It leaves the old disc at 45 degrees and comes in flatter, at 30, because the ring of the new one is larger.
  const end = (c: Point, r: number, along: number, out: number): Point => ({
    x: fmt(c.x + (u.x * along + n.x * out) * (r + CLEAR)),
    y: fmt(c.y + (u.y * along + n.y * out) * (r + CLEAR)),
  });
  const a = end(from, radii.context, Math.SQRT1_2, Math.SQRT1_2);
  const b = end(to, radii.active, -Math.sqrt(3) / 2, 0.5);
  const apex = spacing * 0.5;
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  // A quadratic passes half way between its control point and the middle of its ends, which sit this far out already.
  const ends = ((a.x + b.x) / 2 - mid.x) * n.x + ((a.y + b.y) / 2 - mid.y) * n.y;
  const reach = 2 * apex - ends;
  const control = { x: fmt(mid.x + n.x * reach), y: fmt(mid.y + n.y * reach) };
  return {
    path: `M${a.x},${a.y} Q${control.x},${control.y} ${b.x},${b.y}`,
    head: null,
    label: via === "hammer" ? "H" : "P",
    labelAt: { x: fmt(mid.x + n.x * apex), y: fmt(mid.y + n.y * apex) },
  };
}
