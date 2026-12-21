import type { ChordDef, ChordFamily, ChordQualityId } from "@gt/contracts";

/**
 * Builds a chord definition. Intervals are semitones above the root written
 * as interval numbers: extensions sit an octave up (9 is 14, #9 is 15, 11 is
 * 17, #11 is 18, b13 is 20, 13 is 21) so the tone's role can be read from it.
 */
function chord(
  id: ChordQualityId,
  symbol: string,
  intervals: number[],
  family: ChordFamily,
  optional?: number[],
): ChordDef {
  const frozen = Object.freeze([...intervals]) as number[];
  const def: ChordDef =
    optional === undefined
      ? { id, symbol, intervals: frozen, family }
      : { id, symbol, intervals: frozen, family, optional: Object.freeze([...optional]) as number[] };
  return Object.freeze(def);
}

/**
 * The 30 chord qualities of 03 section 1.3, written from interval formulas.
 * Voicing conventions: an eleventh chord leaves out the third (it clashes a
 * minor ninth against the eleventh), a thirteenth leaves out the eleventh for
 * the same reason, 7b13 leaves out the fifth (a semitone under the b13), and
 * 7alt is represented by the 7#5#9 set. `optional` lists what a voicing or
 * the no-fifth naming may drop, the perfect fifth first; triads, power and
 * suspended triads drop nothing. The table is deeply frozen (the record, each
 * definition and its `intervals` and `optional` arrays): mutation throws in
 * strict mode and nothing in the package writes to it.
 * @public
 */
export const CHORDS: Readonly<Record<ChordQualityId, ChordDef>> = Object.freeze({
  maj: chord("maj", "", [0, 4, 7], "major"),
  m: chord("m", "m", [0, 3, 7], "minor"),
  dim: chord("dim", "dim", [0, 3, 6], "diminished"),
  aug: chord("aug", "aug", [0, 4, 8], "augmented"),
  sus2: chord("sus2", "sus2", [0, 2, 7], "suspended"),
  sus4: chord("sus4", "sus4", [0, 5, 7], "suspended"),
  "5": chord("5", "5", [0, 7], "power"),
  "6": chord("6", "6", [0, 4, 7, 9], "major", [7]),
  m6: chord("m6", "m6", [0, 3, 7, 9], "minor", [7]),
  "6/9": chord("6/9", "6/9", [0, 4, 7, 9, 14], "major", [7]),
  "7": chord("7", "7", [0, 4, 7, 10], "dominant", [7]),
  maj7: chord("maj7", "maj7", [0, 4, 7, 11], "major", [7]),
  m7: chord("m7", "m7", [0, 3, 7, 10], "minor", [7]),
  m7b5: chord("m7b5", "m7b5", [0, 3, 6, 10], "diminished"),
  dim7: chord("dim7", "dim7", [0, 3, 6, 9], "diminished"),
  mMaj7: chord("mMaj7", "mMaj7", [0, 3, 7, 11], "minor", [7]),
  "9": chord("9", "9", [0, 4, 7, 10, 14], "dominant", [7]),
  maj9: chord("maj9", "maj9", [0, 4, 7, 11, 14], "major", [7]),
  m9: chord("m9", "m9", [0, 3, 7, 10, 14], "minor", [7]),
  "11": chord("11", "11", [0, 7, 10, 14, 17], "dominant", [7, 14]),
  m11: chord("m11", "m11", [0, 3, 7, 10, 14, 17], "minor", [7, 14]),
  "13": chord("13", "13", [0, 4, 7, 10, 14, 21], "dominant", [7, 14]),
  add9: chord("add9", "add9", [0, 4, 7, 14], "major", [7]),
  madd9: chord("madd9", "madd9", [0, 3, 7, 14], "minor", [7]),
  "7sus4": chord("7sus4", "7sus4", [0, 5, 7, 10], "suspended", [7]),
  "7b9": chord("7b9", "7b9", [0, 4, 7, 10, 13], "dominant", [7]),
  "7#9": chord("7#9", "7#9", [0, 4, 7, 10, 15], "dominant", [7]),
  "7#11": chord("7#11", "7#11", [0, 4, 7, 10, 18], "dominant", [7]),
  "7b13": chord("7b13", "7b13", [0, 4, 10, 20], "dominant"),
  "7alt": chord("7alt", "7alt", [0, 4, 8, 10, 15], "dominant"),
});

/**
 * Tie-break order for `nameChord` when two names match equally well: the
 * more common quality first (Am7 before C6 for A C E G).
 */
export const NAMING_PRIORITY: readonly ChordQualityId[] = Object.freeze([
  "maj", "m", "7", "m7", "maj7", "5", "sus4", "sus2", "dim", "aug",
  "m7b5", "dim7", "6", "m6", "add9", "madd9", "9", "m9", "maj9", "7sus4",
  "6/9", "11", "m11", "13", "mMaj7", "7b9", "7#9", "7#11", "7b13", "7alt",
]);

/**
 * Parse tokens that are not quality ids themselves (03 section 1.3). Every
 * alias is another spelling of exactly that quality. A spelling with a tone no
 * quality has (`m(b6)`, `add11`) does not belong here.
 */
export const QUALITY_ALIASES: Readonly<Record<string, ChordQualityId>> = Object.freeze({
  "": "maj",
  M: "maj",
  min: "m",
  "-": "m",
  o: "dim",
  "+": "aug",
  "ø": "m7b5",
  "7M": "maj7",
  M7: "maj7",
  M9: "maj9",
  m7M: "mMaj7",
  mM7: "mMaj7",
  sus: "sus4",
  "7sus": "7sus4",
  add2: "add9",
  madd2: "madd9",
  "(add9)": "add9",
  "m(add9)": "madd9",
  "6(9)": "6/9",
  "m7(b5)": "m7b5",
  "7(b9)": "7b9",
  "7(#9)": "7#9",
  "7(#11)": "7#11",
  "7(b13)": "7b13",
});
