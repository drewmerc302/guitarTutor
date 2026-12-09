import type { Seconds, TempoMap, Tick } from "@gt/contracts";
import { ticksToSeconds } from "@gt/timeline";
import { MAX_SPEED, MIN_SPEED } from "./constants.js";

/** Speed clamped to 0.25 to 1; a non-finite speed plays at 1. */
export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
}

/** Playback-clock seconds of an unrolled tick at `speed`. */
export function playSeconds(map: TempoMap, tick: Tick, speed: number): Seconds {
  return ticksToSeconds(map, tick) / speed;
}

/** Playback seconds from `tick` to `tick + length` at `speed`. */
export function playSpan(map: TempoMap, tick: Tick, length: Tick, speed: number): Seconds {
  return (ticksToSeconds(map, tick + length) - ticksToSeconds(map, tick)) / speed;
}

/** First index in `[0, n)` whose `key(i)` is at least `x`, for a non-decreasing `key`. */
export function lowerBound(n: number, key: (i: number) => number, x: number): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(mid) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
