import type { MarkerColorKey } from "@gt/contracts";

// Typed as a Record over the contract's union: a key added to MarkerColorKey
// and not listed here fails the type-check, so this list cannot go stale.
const KEYS: Record<MarkerColorKey, true> = {
  "role:root": true,
  "role:chordTone": true,
  "role:scaleTone": true,
  "role:outside": true,
  "finger:0": true,
  "finger:1": true,
  "finger:2": true,
  "finger:3": true,
  "finger:4": true,
  "inversion:0": true,
  "inversion:1": true,
  "inversion:2": true,
  "shape:C": true,
  "shape:A": true,
  "shape:G": true,
  "shape:E": true,
  "shape:D": true,
};

export const EVERY_KEY = Object.keys(KEYS) as MarkerColorKey[];
