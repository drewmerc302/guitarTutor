import type { Instrument } from "@gt/contracts";

/** The name of the preset these strings are, or `undefined` when they are none of them. */
export function presetName(_strings: readonly number[]): string | undefined {
  return undefined;
}

/** True when two instruments have the same strings, as a player hears them, and the same capo. */
export function sameInstrument(_a: Instrument, _b: Instrument): boolean {
  return false;
}
