import type { Point } from "@gt/contracts";
import { fmt } from "./geometry";

/** How long a link arc is drawn after its marker first appears, in wall-clock milliseconds (02 section 5.2). */
export const LINK_ARC_MS = 120;

export type LinkVia = "hammer" | "pull" | "slide";

/** True while the arc should be drawn: always without a clock, else for `LINK_ARC_MS` after first sight. */
export function linkArcVisible(firstSeenMs: number | undefined, nowMs: number | undefined): boolean {
  if (nowMs === undefined || firstSeenMs === undefined) return true;
  return nowMs - firstSeenMs < LINK_ARC_MS;
}

/**
 * Updates `seen` for this frame: records `nowMs` for each key not yet there and
 * forgets keys that are no longer linked, so a marker that comes back starts a new window.
 * Without a clock nothing is recorded (the arcs are always drawn).
 */
export function trackFirstSeen(seen: Map<string, number>, linkedKeys: readonly string[], nowMs: number | undefined): void {
  if (nowMs === undefined) return;
  const live = new Set(linkedKeys);
  for (const key of seen.keys()) if (!live.has(key)) seen.delete(key);
  for (const key of linkedKeys) if (!seen.has(key)) seen.set(key, nowMs);
}

export interface LinkArcShape {
  /** SVG path data from `from` to `to`. */
  path: string;
  /** Text drawn at `labelAt` (H or P); null for a slide, which is told apart by its straight line. */
  label: string | null;
  labelAt: Point;
  /** True when the path is a straight line (a slide). */
  straight: boolean;
  /** SVG `points` of an arrow head at `to`, for a slide; null for the arcs. */
  head: string | null;
}

/**
 * The link from the previous note (`from`) to the note it leads to (`to`), in
 * pixels: a hammer-on is an arc marked H, a pull-off a dashed arc marked P, a
 * slide a straight line with an arrow head. A hammer-on goes toward the bridge
 * and a pull-off back, and the arcs are mirrored relative to their direction of
 * travel, so on a horizontal neck both arch over the top.
 */
export function linkArcShape(from: Point, to: Point, via: LinkVia): LinkArcShape {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const start = `M${fmt(from.x)},${fmt(from.y)}`;
  const end = `${fmt(to.x)},${fmt(to.y)}`;

  if (via === "slide") {
    const ux = len < 1e-6 ? 1 : dx / len;
    const uy = len < 1e-6 ? 0 : dy / len;
    const back = { x: to.x - ux * 9, y: to.y - uy * 9 };
    const head = [
      `${fmt(to.x)},${fmt(to.y)}`,
      `${fmt(back.x - uy * 4)},${fmt(back.y + ux * 4)}`,
      `${fmt(back.x + uy * 4)},${fmt(back.y - ux * 4)}`,
    ].join(" ");
    return { path: `${start} L${end}`, label: null, labelAt: { x: fmt(mid.x), y: fmt(mid.y - 9) }, straight: true, head };
  }

  // The unit normal: up for a hammer-on toward the bridge, mirrored for a pull-off.
  const side = via === "pull" ? -1 : 1;
  const nx = len < 1e-6 ? 0 : (side * dy) / len;
  const ny = len < 1e-6 ? -1 : (-side * dx) / len;
  const bulge = Math.min(30, Math.max(12, len * 0.4));
  const control = { x: mid.x + nx * 2 * bulge, y: mid.y + ny * 2 * bulge };
  return {
    path: `${start} Q${fmt(control.x)},${fmt(control.y)} ${end}`,
    label: via === "hammer" ? "H" : "P",
    labelAt: { x: fmt(mid.x + nx * (bulge + 8)), y: fmt(mid.y + ny * (bulge + 8)) },
    straight: false,
    head: null,
  };
}
