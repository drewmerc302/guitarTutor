import type { TimeSignature } from "@gt/contracts";

/** Ticks per quarter note, fixed for the whole engine (contracts `Ppq`). */
export const PPQ = 960;

/** Highest fret any note may use (contracts `FretNumber`). */
export const MAX_FRET = 24;

/** Sanity cap on the number of bars a score built or unrolled here may have. */
export const MAX_BARS = 10_000;

/** Length of a bar in ticks: `[6, 8]` is 6 eighth notes, 2880. */
export function barTicks(timeSig: TimeSignature): number {
  return (timeSig[0] * PPQ * 4) / timeSig[1];
}

/** Deep copy of plain data (numbers, strings, booleans, arrays, plain objects). */
export function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => clone(v)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      Object.defineProperty(out, k, { value: clone(v), writable: true, enumerable: true, configurable: true });
    }
    return out as T;
  }
  return value;
}

/** Whether `value` is an integer in `lo..hi`, both inclusive. */
export function intIn(value: number, lo: number, hi: number): boolean {
  return Number.isInteger(value) && value >= lo && value <= hi;
}
