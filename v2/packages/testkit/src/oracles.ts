import { Chord, Interval, Note, Scale } from "tonal";

const sortedPcs = (notes: readonly string[], what: string): number[] => {
  if (notes.length === 0) throw new Error(`tonal oracle: unknown ${what}`);
  const pcs = notes.map((n) => Note.chroma(n));
  if (pcs.some((p) => p === undefined || Number.isNaN(p))) throw new Error(`tonal oracle: bad notes for ${what}`);
  return [...new Set(pcs as number[])].sort((x, y) => x - y);
};

/** Sorted pitch classes of a Tonal scale, e.g. `("C", "major")`. Tonal is a test oracle only. */
export function oracleScalePcs(tonic: string, tonalScaleName: string): number[] {
  return sortedPcs(Scale.get(`${tonic} ${tonalScaleName}`).notes, `scale "${tonic} ${tonalScaleName}"`);
}

/** Sorted pitch classes of a Tonal chord symbol, e.g. `"Cmaj7"`. */
export function oracleChordPcs(tonalSymbol: string): number[] {
  return sortedPcs(Chord.get(tonalSymbol).notes, `chord "${tonalSymbol}"`);
}

/** Tonal's short name for an interval of `semitones`, e.g. 7 gives `"5P"`. */
export function oracleIntervalName(semitones: number): string {
  const name = Interval.fromSemitones(semitones);
  if (name === "") throw new Error(`tonal oracle: no interval for ${semitones} semitones`);
  return name;
}
