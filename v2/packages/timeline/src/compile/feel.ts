/**
 * Swing and triplet feel, applied to bar-relative ticks when compiling (02 section 11).
 */

import type { Feel, Tick } from "@gt/contracts";

/**
 * Each feel swings pairs of notes inside a window (a quarter for eighth feels, an eighth for
 * sixteenth feels): the written midpoint of the window moves to `ratio` of the window.
 * Triplet: long-short 2:1, split at 2/3. Dotted: long-short 3:1, split at 3/4. Scottish (the
 * reverse dotted "snap"): short-long 1:3, split at 1/4, so two written eighths in a quarter
 * sound at 0 and 240 (two beats: 0, 240, 960, 1200).
 */
const FEELS: Record<Feel, { window: Tick; ratio: number }> = {
  "triplet-8th": { window: 960, ratio: 2 / 3 },
  "triplet-16th": { window: 480, ratio: 2 / 3 },
  "dotted-8th": { window: 960, ratio: 3 / 4 },
  "dotted-16th": { window: 480, ratio: 3 / 4 },
  "scottish-8th": { window: 960, ratio: 1 / 4 },
  "scottish-16th": { window: 480, ratio: 1 / 4 },
};

/**
 * Moves a bar-relative tick by the bar's feel. Inside each whole window of the bar the time is
 * warped piecewise linearly so the written midpoint lands at the feel's ratio; window edges
 * stay put, so beats on the window grid (and the bar's end) never move. A partial window at
 * the end of an odd-length bar is left straight. Results round to the nearest tick.
 */
export function applyFeel(tick: Tick, feel: Feel | undefined, barLength: Tick): Tick {
  if (feel === undefined) return tick;
  const spec = FEELS[feel];
  if (spec === undefined) return tick;
  const { window, ratio } = spec;
  const base = Math.floor(tick / window) * window;
  if (base + window > barLength || tick < 0) return tick;
  const x = tick - base;
  const half = window / 2;
  const mid = window * ratio;
  const y = x <= half ? (x * mid) / half : mid + ((x - half) * (window - mid)) / half;
  return base + Math.round(y);
}
