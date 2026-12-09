import type { ChordSymbol, ChordToneRole, PitchClass } from "@gt/contracts";
import { CHORDS, chordToneRole, pc } from "@gt/theory";

/** One tone of a chord quality, as an interval above the root. */
export interface ChordTone {
  interval: number;
  pc: number;
  role: ChordToneRole;
}

/**
 * What a voicing of one chord must and may sound.
 *
 * Required tones are every interval of the quality except its droppable
 * ones, plus a slash bass. Droppable tones come from the quality's `optional`
 * list in `@gt/theory` (`CHORDS`), in that order, and only exist for chords
 * of four or more tones: the perfect fifth first for every such quality that
 * has one, then the ninth for `11`, `m11` and `13`. A voicing may leave out a
 * prefix of that list only, so a 13 chord may drop the fifth, or the fifth
 * and the ninth, but never the ninth while keeping the fifth. The qualities
 * that already leave a tone out of their formula (`11` has no third, `13` no
 * eleventh, `7b13` no fifth, `7alt` is 7#5#9) are taken from `CHORDS` as
 * written. Triads, power chords, `m7b5`, `dim7`, `7b13` and `7alt` drop
 * nothing.
 */
export interface ChordInfo {
  symbol: ChordSymbol;
  rootPc: number;
  /** Pitch class the lowest sounded note must have: the slash bass, else the root. */
  bassPc: number;
  /** `allowed[p]` is true when pitch class `p` may sound. */
  allowed: boolean[];
  /** Pitch classes every voicing sounds. */
  required: number[];
  /** Pitch classes a voicing may leave out, in drop order. */
  optional: number[];
  /** The quality's tones, root first. */
  tones: ChordTone[];
}

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

/** Role of a sounded pitch class; a slash bass outside the chord counts as an extension. */
export function roleOfPc(info: ChordInfo, p: number): ChordToneRole {
  return chordToneRole(info.symbol, mod12(p) as PitchClass) ?? "extension";
}

/** True when `quality` is an own key of the quality table (rejects `__proto__`, `constructor`, and unknown ids). */
export function isKnownQuality(quality: string): boolean {
  return typeof quality === "string" && Object.prototype.hasOwnProperty.call(CHORDS, quality);
}

export function chordInfo(symbol: ChordSymbol): ChordInfo {
  const def = CHORDS[symbol.quality];
  const rootPc = pc(symbol.root);
  const bassPc = symbol.bass === undefined ? rootPc : pc(symbol.bass);
  const tones: ChordTone[] = def.intervals.map((interval) => {
    const p = mod12(rootPc + interval);
    return { interval, pc: p, role: chordToneRole(symbol, p as PitchClass) ?? "extension" };
  });
  const droppable = def.intervals.length >= 4 ? (def.optional ?? []) : [];
  const optional = droppable.map((i) => mod12(rootPc + i)).filter((p) => p !== bassPc);
  const allowed = Array.from({ length: 12 }, () => false);
  const required: number[] = [];
  for (const t of tones) {
    allowed[t.pc] = true;
    if (!optional.includes(t.pc) && !required.includes(t.pc)) required.push(t.pc);
  }
  allowed[bassPc] = true;
  if (!required.includes(bassPc)) required.push(bassPc);
  return { symbol, rootPc, bassPc, allowed, required, optional, tones };
}
