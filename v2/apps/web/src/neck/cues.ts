import type { Point } from "@gt/contracts";
import type { LinkVia } from "../reference/linkArc";
import type { MarkerRadii } from "./layout";

/** Length of the note-on pulse in wall-clock milliseconds. */
export const PULSE_MS = 120;
export const PULSE_FROM = 1.15;

/** Scale of a sounding marker: 1.15 when first seen, 1.0 from 120 ms on, and 1 without a clock. */
export function pulseScale(firstSeenMs: number | undefined, nowMs: number | undefined): number {
  throw new Error(`not implemented: ${firstSeenMs} ${nowMs}`);
}

export interface LinkCue {
  path: string;
  /** SVG `points` of the arrow head of a slide, else null. */
  head: string | null;
  /** H or P, else null. */
  label: string | null;
  labelAt: Point;
}

/**
 * The cue from the previous note to the one it leads to, in pixels. A hammer-on
 * or pull-off is an arc that starts and ends at the edge of the discs and stays
 * inside the gap between two strings (`spacing` apart); a slide is a straight
 * arrow along the string that stops at the marker.
 */
export function linkCue(from: Point, to: Point, via: LinkVia, radii: MarkerRadii, spacing: number): LinkCue {
  throw new Error(`not implemented: ${from.x} ${to.x} ${via} ${radii.active} ${spacing}`);
}
