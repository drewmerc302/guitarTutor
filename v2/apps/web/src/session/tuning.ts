import type { Instrument } from "@gt/contracts";
import { TUNINGS } from "@gt/fretboard";

const pitchClass = (midi: number): number => ((midi % 12) + 12) % 12;

/** Same number of strings, and each the same note: a file may write them an octave up or down. */
const alike = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((m, i) => pitchClass(m) === pitchClass(b[i] ?? -1));

/** The name of the preset whose strings these are, or `undefined` when they are none of them. */
export function presetName(strings: readonly number[]): string | undefined {
  const presets = Object.values(TUNINGS);
  return (presets.find((t) => t.tuning.length === strings.length && t.tuning.every((m, i) => m === strings[i])) ?? presets.find((t) => alike(t.tuning, strings)))?.name;
}

/** True when two instruments have the same strings, as a player hears them, and the same capo. */
export const sameInstrument = (a: Instrument, b: Instrument): boolean => a.capo === b.capo && alike(a.tuning, b.tuning);
