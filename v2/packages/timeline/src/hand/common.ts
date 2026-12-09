import type { FretEvent } from "@gt/contracts";

/**
 * True for a note the fretting hand stops: fret above 0 and not tapped. Open strings never
 * constrain or force a hand position (03 section 5.3), and a tapped note is sounded by the
 * picking hand, so neither counts.
 */
export function isFretted(e: FretEvent): boolean {
  return e.fret > 0 && e.via !== "tap";
}

/** Freezes a value and everything reachable from it; already-frozen parts are left as they are. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
