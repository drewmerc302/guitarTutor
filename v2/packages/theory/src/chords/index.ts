import type {
  ChordDef,
  ChordNameCandidate,
  ChordParseFailure,
  ChordQualityId,
  ChordSymbol,
  ChordToneRole,
  Fail,
  HarmonisedChord,
  HarmonyLevel,
  Key,
  Letter,
  NameChordFailure,
  NameChordOptions,
  NameChordResult,
  NoteName,
  PitchClass,
  Result,
  RomanNumeral,
  ScaleDegreeNumber,
  SevenNoteScaleId,
} from "@gt/contracts";
import { parseNote, pc, preferFlats, spell, spellChord } from "../notes/index.js";
import { SCALES } from "../scales/index.js";
import { CHORDS, NAMING_PRIORITY, QUALITY_ALIASES } from "./table.js";

export { CHORDS } from "./table.js";

const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;
/** Pitch classes that are natural notes. */
const NATURALS: ReadonlyMap<number, Letter> = new Map(LETTERS.map((l, i) => [MAJOR[i] ?? 0, l]));
/** Sharp and flat spellings of the five black keys, by pitch class. */
const BLACK_KEYS: ReadonlyMap<number, [NoteName, NoteName]> = new Map([
  [1, [{ letter: "C", accidental: 1 }, { letter: "D", accidental: -1 }]],
  [3, [{ letter: "D", accidental: 1 }, { letter: "E", accidental: -1 }]],
  [6, [{ letter: "F", accidental: 1 }, { letter: "G", accidental: -1 }]],
  [8, [{ letter: "G", accidental: 1 }, { letter: "A", accidental: -1 }]],
  [10, [{ letter: "A", accidental: 1 }, { letter: "B", accidental: -1 }]],
]);
/** Degree and accidental for each semitone offset from the tonic, used when the root's letter gives no usable degree. */
const CHROMATIC_DEGREES: readonly [ScaleDegreeNumber, -1 | 0 | 1][] = [
  [1, 0], [2, -1], [2, 0], [3, -1], [3, 0], [4, 0], [4, 1], [5, 0], [6, -1], [6, 0], [7, -1], [7, 0],
];
const ACCIDENTAL_CHARS = new Set(["#", "b", "♯", "♭", "x", "𝄪", "𝄫"]);
const LEVEL_SIZE: Readonly<Record<HarmonyLevel, number>> = {
  triad: 3,
  seventh: 4,
  ninth: 5,
  eleventh: 6,
  thirteenth: 7,
};
/** Text after the numeral and mark. Minor qualities drop their `m` (the lower case carries it). */
const NUMERAL_SUFFIX: Readonly<Record<ChordQualityId, string>> = {
  maj: "",
  m: "",
  dim: "",
  aug: "",
  sus2: "sus2",
  sus4: "sus4",
  "5": "5",
  "6": "6",
  m6: "6",
  "6/9": "6/9",
  "7": "7",
  maj7: "maj7",
  m7: "7",
  m7b5: "ø7",
  dim7: "7",
  mMaj7: "maj7",
  "9": "9",
  maj9: "maj9",
  m9: "9",
  "11": "11",
  m11: "11",
  "13": "13",
  add9: "add9",
  madd9: "add9",
  "7sus4": "7sus4",
  "7b9": "7b9",
  "7#9": "7#9",
  "7#11": "7#11",
  "7b13": "7b13",
  "7alt": "7alt",
};
const SCORE_EXACT = 3000;
const SCORE_NO_FIFTH = 2000;

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

function toPc(n: number): PitchClass {
  return mod12(Math.round(n)) as PitchClass;
}

function fail<C extends string>(reason: C, message?: string): Fail<C> {
  return message === undefined ? { ok: false, reason } : { ok: false, reason, message };
}

function qualityOf(token: string): ChordQualityId | undefined {
  if (Object.prototype.hasOwnProperty.call(CHORDS, token)) return token as ChordQualityId;
  return Object.prototype.hasOwnProperty.call(QUALITY_ALIASES, token) ? QUALITY_ALIASES[token] : undefined;
}

/** Pitch classes of `intervals` above `root`, as a set. */
function pcSet(root: number, intervals: readonly number[]): Set<number> {
  return new Set(intervals.map((i) => mod12(root + i)));
}

function sameSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** True when a chord has a minor third and no major third (it reads in a minor key signature). */
function isMinorish(def: ChordDef): boolean {
  return def.intervals.includes(3) && !def.intervals.includes(4);
}

/**
 * Parse a chord symbol: a root (letter plus accidentals, as `parseNote`), a
 * quality token from 03 section 1.3 (every `ChordQualityId` plus aliases such
 * as `M`, `min`, `-`, `o`, `+`, `ø`, `7M`, `sus`, `7(#9)`; nothing means
 * major), and an optional slash bass. Tokens are case-sensitive (`M` is major, `m` minor). `6/9` is read as
 * a quality before any slash is taken as a bass, so `C6/9` is C six-nine and
 * `C6/9/E` has bass E. The quality is kept exactly as parsed; an extended
 * chord is never folded down to its triad. Input is strict: whitespace
 * anywhere in the text (surrounding or embedded) is rejected with
 * `unrecognised-root`, and a slash bass must start with an upper-case letter
 * (`C/e` fails with `unrecognised-bass`). Only blank input is `empty-input`.
 * @public
 */
export function parseChord(text: string): Result<ChordSymbol, ChordParseFailure> {
  if (text.trim().length === 0) return fail("empty-input");
  if (/\s/u.test(text)) return fail("unrecognised-root", `"${text}" contains whitespace`);
  const trimmed = text;
  const chars = Array.from(trimmed);
  let end = 1;
  while (end < chars.length && ACCIDENTAL_CHARS.has(chars[end] ?? "")) end++;
  const root = parseNote(chars.slice(0, end).join(""));
  if (!root.ok) return fail("unrecognised-root", `"${trimmed}" does not start with a note`);
  const rest = chars.slice(end).join("");
  const whole = qualityOf(rest);
  if (whole !== undefined) return { ok: true, value: { root: root.value, quality: whole } };
  const slash = rest.lastIndexOf("/");
  const quality = slash < 0 ? undefined : qualityOf(rest.slice(0, slash));
  if (quality === undefined) return fail("unrecognised-quality", `"${rest}" is not a chord quality`);
  const bass = /^[A-G]/u.test(rest.slice(slash + 1)) ? parseNote(rest.slice(slash + 1)) : { ok: false as const };
  if (!bass.ok) return fail("unrecognised-bass", `"${rest.slice(slash + 1)}" is not a bass note`);
  return { ok: true, value: { root: root.value, quality, bass: bass.value } };
}

/**
 * Pitch classes of a chord: its tones in interval order, root first, without
 * repeats. A slash bass that is not a chord tone is added last.
 * @public
 */
export function chordPcs(symbol: ChordSymbol): PitchClass[] {
  const root = pc(symbol.root);
  const out: PitchClass[] = [];
  for (const i of CHORDS[symbol.quality].intervals) {
    const p = toPc(root + i);
    if (!out.includes(p)) out.push(p);
  }
  if (symbol.bass !== undefined) {
    const b = pc(symbol.bass);
    if (!out.includes(b)) out.push(b);
  }
  return out;
}

function roleOf(interval: number, def: ChordDef): ChordToneRole {
  if (interval >= 12) return "extension";
  switch (interval) {
    case 0:
      return "root";
    case 3:
    case 4:
      return "third";
    case 6:
    case 7:
    case 8:
      return "fifth";
    case 9:
      return def.id === "dim7" ? "seventh" : "extension";
    case 10:
    case 11:
      return "seventh";
    default:
      return "extension";
  }
}

/**
 * Role of a pitch class in a chord, read from the quality's interval (a b5 or
 * #5 is the fifth, the bb7 of a diminished seventh is the seventh; sixths,
 * the second or fourth of a suspended chord and every tone written an octave
 * up, such as #11 or b13, are extensions). `null` when the pitch class is not
 * a tone of the quality (a slash bass outside the chord included).
 * @public
 */
export function chordToneRole(symbol: ChordSymbol, pitchClass: PitchClass): ChordToneRole | null {
  const def = CHORDS[symbol.quality];
  const root = pc(symbol.root);
  const target = mod12(pitchClass);
  const interval = def.intervals.find((i) => mod12(root + i) === target);
  return interval === undefined ? null : roleOf(interval, def);
}

/** Spell a root without a key: naturals as is, black keys by the key signature with fewer accidentals. */
function plainRoot(root: number, def: ChordDef): NoteName {
  const natural = NATURALS.get(root);
  if (natural !== undefined) return { letter: natural, accidental: 0 };
  const [sharp, flat] = BLACK_KEYS.get(root) ?? [{ letter: "C", accidental: 0 }, { letter: "C", accidental: 0 }];
  const flats = preferFlats(root as PitchClass, isMinorish(def) ? SCALES.aeolian : SCALES.ionian);
  return { ...(flats ? flat : sharp) };
}

function buildSymbol(root: number, quality: ChordQualityId, bass: number | undefined, key: Key | undefined): ChordSymbol {
  const def = CHORDS[quality];
  const rootName = key === undefined ? plainRoot(root, def) : spell(key, root as PitchClass);
  if (bass === undefined) return { root: rootName, quality };
  const tones = spellChord(rootName, def);
  const fromChord = tones.ok ? tones.value.find((t) => pc(t) === bass) : undefined;
  const bassName =
    fromChord ??
    spell(key ?? { tonic: rootName, mode: isMinorish(def) ? "aeolian" : "ionian" }, bass as PitchClass);
  return { root: rootName, quality, bass: { ...bassName } };
}

function matchKind(set: ReadonlySet<number>, root: number, def: ChordDef): "exact" | "no-fifth" | undefined {
  const template = pcSet(root, def.intervals);
  if (sameSet(template, set)) return "exact";
  if (def.optional?.includes(7) === true) {
    template.delete(mod12(root + 7));
    if (sameSet(template, set)) return "no-fifth";
  }
  return undefined;
}

/**
 * Name a pitch-class set. Every quality is tried on every root: an exact
 * match of the set scores highest, then a match that leaves out the perfect
 * fifth (for qualities whose `optional` includes it). When `options.bass` is
 * given (it is added to the set) and differs from a candidate's root, that
 * candidate becomes an `inversion` in slash notation and ranks below every
 * root-position match. Equal matches are ordered by how common the quality is,
 * then by root pitch class. Roots are spelled in `options.key` when given,
 * otherwise by the key signature with fewer accidentals; a slash bass takes
 * its chord-tone spelling. Input is normalised: integers are taken mod 12
 * (so 12 and -12 are 0), and values that are not finite integers (NaN,
 * Infinity, 0.5) are dropped, as is a `bass` option of that kind. Fails with
 * `too-few-tones` below two distinct valid pitch classes and `no-candidates`
 * when nothing matches.
 * @public
 */
export function nameChord(
  pitchClasses: Iterable<PitchClass>,
  options: NameChordOptions = {},
): Result<NameChordResult, NameChordFailure> {
  const set = new Set<number>();
  for (const p of pitchClasses) if (Number.isInteger(p)) set.add(mod12(p));
  const bass = options.bass !== undefined && Number.isInteger(options.bass) ? mod12(options.bass) : undefined;
  if (bass !== undefined) set.add(bass);
  if (set.size < 2) return fail("too-few-tones");
  const candidates: ChordNameCandidate[] = [];
  NAMING_PRIORITY.forEach((quality, priority) => {
    const def = CHORDS[quality];
    for (let root = 0; root < 12; root++) {
      const kind = matchKind(set, root, def);
      if (kind === undefined) continue;
      const inverted = bass !== undefined && bass !== root;
      const base = kind === "exact" ? SCORE_EXACT : SCORE_NO_FIFTH;
      candidates.push({
        chord: buildSymbol(root, quality, inverted ? bass : undefined, options.key),
        match: inverted ? "inversion" : kind,
        score: (inverted ? base / 2 : base) - priority,
      });
    }
  });
  candidates.sort((a, b) => b.score - a.score);
  const [best, ...alternatives] = candidates;
  if (best === undefined) return fail("no-candidates");
  return { ok: true, value: { best, alternatives } };
}

/** Degree and accidental of `root` against the major scale on `tonic`, by the root's letter. */
function degreeOf(tonic: NoteName, root: NoteName): [ScaleDegreeNumber, -1 | 0 | 1] {
  const steps = (((LETTERS.indexOf(root.letter) - LETTERS.indexOf(tonic.letter)) % 7) + 7) % 7;
  let diff = mod12(pc(root) - (pc(tonic) + (MAJOR[steps] ?? 0)));
  if (diff > 6) diff -= 12;
  if (diff >= -1 && diff <= 1) return [(steps + 1) as ScaleDegreeNumber, diff as -1 | 0 | 1];
  return CHROMATIC_DEGREES[mod12(pc(root) - pc(tonic))] ?? [1, 0];
}

function buildNumeral(
  key: Key,
  root: NoteName,
  numeralCase: RomanNumeral["case"],
  mark: RomanNumeral["mark"],
  suffix: string,
): RomanNumeral {
  const [degree, accidental] = degreeOf(key.tonic, root);
  const roman = ROMAN[degree - 1] ?? "I";
  const prefix = accidental < 0 ? "b" : accidental > 0 ? "#" : "";
  const body = numeralCase === "upper" ? roman : roman.toLowerCase();
  return { text: `${prefix}${body}${mark}${suffix}`, degree, accidental, case: numeralCase, mark };
}

/**
 * Roman numeral of a chord in a key. The degree comes from the root's letter
 * and its accidental is relative to the MAJOR scale on the key's tonic in
 * every mode, so Bb in C major and G in A minor are both bVII and C in A
 * minor is bIII (a spelling more than one semitone off, such as a bb7, falls
 * back to b2 b3 #4 b6 b7 by pitch). Lower case for a minor third, upper case
 * otherwise; mark `°` for dim and dim7, `+` for aug. The quality suffix
 * follows: `7`, `maj7`, `ø7` (m7b5, no mark), `6`, `9`, `sus4` and so on, with
 * the `m` of minor qualities dropped (ii7, imaj7). A slash bass is ignored.
 * @public
 */
export function romanNumeral(key: Key, symbol: ChordSymbol): RomanNumeral {
  const def = CHORDS[symbol.quality];
  const mark = symbol.quality === "dim" || symbol.quality === "dim7" ? "°" : symbol.quality === "aug" ? "+" : "";
  return buildNumeral(key, symbol.root, def.intervals.includes(3) ? "lower" : "upper", mark, NUMERAL_SUFFIX[symbol.quality]);
}

/** Numeral for a stack that has no quality name: case and mark from its triad, no suffix. */
function triadNumeral(key: Key, root: NoteName, intervals: readonly number[]): RomanNumeral {
  const third = intervals[1];
  const fifth = intervals[2];
  const mark = third === 3 && fifth === 6 ? "°" : third === 4 && fifth === 8 ? "+" : "";
  return buildNumeral(key, root, third === 3 ? "lower" : "upper", mark, "");
}

/** The quality whose pitch-class set on the root equals the stack's, if any. */
function qualityForStack(intervals: readonly number[]): ChordQualityId | undefined {
  const stack = pcSet(0, intervals);
  return NAMING_PRIORITY.find((q) => sameSet(pcSet(0, CHORDS[q].intervals), stack));
}

/**
 * Name an extended stack (ninth and above): the quality with the most tones
 * whose pitch classes are all in the stack and which contains the stack's
 * root, its third (or sus tone: the stack's second tone) and its seventh.
 * Ties go to the earlier `NAMING_PRIORITY` entry.
 */
function qualityForExtendedStack(intervals: readonly number[]): ChordQualityId | undefined {
  const stack = pcSet(0, intervals);
  const required = [0, intervals[1], intervals[3]].filter((x): x is number => x !== undefined).map(mod12);
  let best: ChordQualityId | undefined;
  let bestSize = 0;
  for (const q of NAMING_PRIORITY) {
    const tones = pcSet(0, CHORDS[q].intervals);
    if (tones.size <= bestSize) continue;
    if (![...tones].every((t) => stack.has(t))) continue;
    if (!required.every((r) => tones.has(r))) continue;
    best = q;
    bestSize = tones.size;
  }
  return best;
}

/**
 * Stack thirds on each degree of a seven-note scale: 3 tones for `triad`, 4
 * for `seventh`, up to all 7 for `thirteenth`. Roots are spelled by the key
 * (`tonic` in mode `scaleId`); numerals come from `romanNumeral`, or from the
 * stack's triad when the stack has no name. `intervals` always carries the
 * full stack. Naming rule: at `triad` and `seventh` a stack is named by exact
 * match (the quality whose pitch-class set on that root equals the stack's).
 * At `ninth`, `eleventh` and `thirteenth` it is named by the LARGEST table
 * quality whose pitch classes are a subset of the stack's and which contains
 * the stack's root, third (or sus tone when there is no third) and seventh;
 * ties go to the earlier `NAMING_PRIORITY` entry. `chord` is null only when no
 * quality fits. So C ionian thirteenth names G as G13 but C as Cmaj9 (the
 * table has no maj13). A `scaleId` that is not a seven-note scale, or a
 * `level` that is not a harmony level, returns `[]` instead of throwing.
 * @public
 */
export function harmonise(tonic: NoteName, scaleId: SevenNoteScaleId, level: HarmonyLevel): HarmonisedChord[] {
  if (!Object.prototype.hasOwnProperty.call(SCALES, scaleId)) return [];
  if (!Object.prototype.hasOwnProperty.call(LEVEL_SIZE, level)) return [];
  const scale = SCALES[scaleId].intervals;
  if (scale.length !== 7) return [];
  const key: Key = { tonic: { ...tonic }, mode: scaleId };
  const base = pc(tonic);
  const size = LEVEL_SIZE[level];
  const extended = size >= 5;
  return scale.map((rootSemis, i) => {
    const intervals: number[] = [];
    for (let k = 0; k < size; k++) {
      const index = i + 2 * k;
      intervals.push((scale[index % 7] ?? 0) + 12 * Math.floor(index / 7) - rootSemis);
    }
    const root = spell(key, toPc(base + rootSemis));
    const quality = extended ? qualityForExtendedStack(intervals) : qualityForStack(intervals);
    const chord: ChordSymbol | null = quality === undefined ? null : { root: { ...root }, quality };
    return {
      degree: (i + 1) as ScaleDegreeNumber,
      root,
      intervals,
      chord,
      numeral: chord === null ? triadNumeral(key, root, intervals) : romanNumeral(key, chord),
    };
  });
}
