import type {
  Accidental,
  ChordDef,
  Fail,
  Key,
  KeyMode,
  Letter,
  NoteName,
  NoteParseFailure,
  PitchClass,
  Result,
  ScaleDef,
  ScaleId,
} from "@gt/contracts";
import { SCALES } from "../scales/catalogue.js";

/**
 * Failure codes of the spelling functions that take caller-supplied
 * definitions.
 * - `invalid-definition`: the interval list is empty, does not start at the
 *   tonic or root, or holds a non-integer.
 * - `unspellable`: no spelling exists within double accidentals (for example a
 *   seven-note scale on a tonic that would need a triple sharp).
 */
export type SpellFailure = "invalid-definition" | "unspellable";

/** Letters in ascending order from C, so index arithmetic matches the staff. */
const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
/** Pitch class of each natural letter, same order as `LETTERS`. */
const NATURAL_PC: readonly number[] = [0, 2, 4, 5, 7, 9, 11];
const SHARP_NAMES: readonly NoteName[] = [
  { letter: "C", accidental: 0 },
  { letter: "C", accidental: 1 },
  { letter: "D", accidental: 0 },
  { letter: "D", accidental: 1 },
  { letter: "E", accidental: 0 },
  { letter: "F", accidental: 0 },
  { letter: "F", accidental: 1 },
  { letter: "G", accidental: 0 },
  { letter: "G", accidental: 1 },
  { letter: "A", accidental: 0 },
  { letter: "A", accidental: 1 },
  { letter: "B", accidental: 0 },
];
const FLAT_NAMES: readonly NoteName[] = [
  { letter: "C", accidental: 0 },
  { letter: "D", accidental: -1 },
  { letter: "D", accidental: 0 },
  { letter: "E", accidental: -1 },
  { letter: "E", accidental: 0 },
  { letter: "F", accidental: 0 },
  { letter: "G", accidental: -1 },
  { letter: "G", accidental: 0 },
  { letter: "A", accidental: -1 },
  { letter: "A", accidental: 0 },
  { letter: "B", accidental: -1 },
  { letter: "B", accidental: 0 },
];

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

function toPc(n: number): PitchClass {
  return mod12(Math.round(n)) as PitchClass;
}

function letterIndex(letter: Letter): number {
  return LETTERS.indexOf(letter);
}

function naturalPc(index: number): number {
  return NATURAL_PC[((index % 7) + 7) % 7] ?? 0;
}

function fail<C extends string>(reason: C, message?: string): Fail<C> {
  return message === undefined ? { ok: false, reason } : { ok: false, reason, message };
}

/** The accidental that makes the letter at `index` sound `target`, if within -2..2. */
function accidentalFor(index: number, target: number): Accidental | undefined {
  let diff = mod12(target - naturalPc(index));
  if (diff > 6) diff -= 12;
  if (diff < -2 || diff > 2) return undefined;
  return diff as Accidental;
}

/** Pitch class of a spelled note. */
export function pc(note: NoteName): PitchClass {
  return toPc(naturalPc(letterIndex(note.letter)) + note.accidental);
}

/**
 * Parse note text: a letter A to G (either case) followed by a run of `#`,
 * `b`, `♯`, `♭`, `x`, `𝄪`, `𝄫` or `♮`, all sharps or all flats (no mixing), with a net accidental of -2 to +2. So "bb"
 * is B flat and "f♯" is F sharp.
 */
export function parseNote(text: string): Result<NoteName, NoteParseFailure> {
  const trimmed = text.trim();
  if (trimmed.length === 0) return fail("empty-input");
  const chars = Array.from(trimmed);
  const head = (chars[0] ?? "").toUpperCase();
  const letter = LETTERS.find((l) => l === head);
  if (letter === undefined) return fail("unrecognised-note", `"${trimmed}" does not start with a letter A to G`);
  let total = 0;
  let kind: "sharp" | "flat" | undefined;
  for (const ch of chars.slice(1)) {
    const double = ch === "x" || ch === "𝄪" || ch === "𝄫";
    const k = ch === "#" || ch === "♯" || ch === "x" || ch === "𝄪" ? "sharp" : ch === "b" || ch === "♭" || ch === "𝄫" ? "flat" : undefined;
    if (k === undefined) {
      if (ch !== "♮") return fail("unrecognised-note", `"${ch}" is not an accidental`);
      if (chars.length !== 2) return fail("unrecognised-note", "a natural sign stands alone");
      continue;
    }
    if (kind !== undefined && kind !== k) return fail("unrecognised-note", "mixed sharps and flats");
    kind = k;
    total += (k === "sharp" ? 1 : -1) * (double ? 2 : 1);
  }
  if (total < -2 || total > 2) return fail("unrecognised-note", "more than a double accidental");
  return { ok: true, value: { letter, accidental: total as Accidental } };
}

/**
 * Spell a seven-note scale by letter arithmetic: degree i takes the letter i
 * steps above the tonic letter, and the accidental makes it hit the target
 * pitch class.
 */
function spellSevenNote(tonic: NoteName, intervals: readonly number[]): Result<NoteName[], SpellFailure> {
  const start = letterIndex(tonic.letter);
  const base = pc(tonic);
  const out: NoteName[] = [];
  for (let i = 0; i < intervals.length; i++) {
    const semis = intervals[i] ?? 0;
    const index = start + i;
    const accidental = accidentalFor(index, base + semis);
    const letter = LETTERS[index % 7];
    if (accidental === undefined || letter === undefined) {
      return fail("unspellable", `degree ${i + 1} needs more than a double accidental`);
    }
    out.push({ letter, accidental });
  }
  return { ok: true, value: out };
}

function validIntervals(intervals: readonly number[]): boolean {
  return intervals.length > 0 && intervals[0] === 0 && intervals.every((n) => Number.isInteger(n) && n >= 0);
}

/** Sum of absolute accidentals of the seven-note scale on `tonic`; Infinity when unspellable. */
function signatureCost(tonic: NoteName, intervals: readonly number[]): number {
  const r = spellSevenNote(tonic, intervals);
  return r.ok ? r.value.reduce((s, x) => s + Math.abs(x.accidental), 0) : Infinity;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

/**
 * Whether a scale on `tonic` is better written with flats. The key signature
 * is that of the major key on the tonic, or the natural minor key when the
 * scale has a minor third and no major third. Whichever of the sharp and flat
 * spellings of the tonic gives the smaller signature wins (Db major, 5 flats,
 * beats C sharp major, 7 sharps). A tie (E flat or D sharp minor, F sharp or G
 * flat major) goes to flats for pitch class 3 and sharps otherwise. A natural
 * tonic follows the sign of its own signature (F minor: flats).
 */
export function preferFlats(tonic: PitchClass, scaleDef: ScaleDef): boolean {
  const minorish = scaleDef.intervals.includes(3) && !scaleDef.intervals.includes(4);
  const signature = minorish ? MINOR : MAJOR;
  const sharp = SHARP_NAMES[tonic];
  const flat = FLAT_NAMES[tonic];
  if (sharp === undefined || flat === undefined) return false;
  if (sharp.accidental === 0) {
    const r = spellSevenNote(sharp, signature);
    return r.ok && r.value.reduce((s, x) => s + x.accidental, 0) < 0;
  }
  const costSharp = signatureCost(sharp, signature);
  const costFlat = signatureCost(flat, signature);
  if (costFlat === costSharp) return tonic === 3;
  return costFlat < costSharp;
}

/**
 * Spell a scale from a named tonic. Seven-note scales use letter arithmetic
 * (one letter per degree). Other scales use the tonic as written and pick
 * sharps or flats for the remaining notes: the direction of the tonic's own
 * accidental, or `preferFlats` when the tonic is natural. Never throws.
 */
export function spellScale(tonic: NoteName, scaleDef: ScaleDef): Result<NoteName[], SpellFailure> {
  if (!validIntervals(scaleDef.intervals)) return fail("invalid-definition");
  if (scaleDef.intervals.length === 7) return spellSevenNote(tonic, scaleDef.intervals);
  const flats =
    tonic.accidental < 0 ? true : tonic.accidental > 0 ? false : preferFlats(pc(tonic), scaleDef);
  const table = flats ? FLAT_NAMES : SHARP_NAMES;
  const base = pc(tonic);
  const out: NoteName[] = scaleDef.intervals.map((semis, i) => {
    if (i === 0) return { letter: tonic.letter, accidental: tonic.accidental };
    const name = table[mod12(base + semis)] ?? tonic;
    return { letter: name.letter, accidental: name.accidental };
  });
  return { ok: true, value: out };
}

function rotate(intervals: readonly number[], k: number): number[] {
  const first = intervals[k] ?? 0;
  return intervals.map((x) => mod12(x - first)).sort((a, b) => a - b);
}

function modesOfParent(ids: readonly string[], parent: readonly number[]): [string, number[]][] {
  return ids.map((id, k) => [id, rotate(parent, k)]);
}

/** Interval sets of the keys' modes, derived by rotating each parent scale. */
const KEY_MODE_INTERVALS: ReadonlyMap<string, number[]> = new Map<string, number[]>([
  ...modesOfParent(
    ["ionian", "dorian", "phrygian", "lydian", "mixolydian", "aeolian", "locrian"],
    MAJOR,
  ),
  ...modesOfParent(
    [
      "melodic-minor",
      "dorian-b2",
      "lydian-augmented",
      "lydian-dominant",
      "mixolydian-b6",
      "locrian-natural-2",
      "altered",
    ],
    [0, 2, 3, 5, 7, 9, 11],
  ),
  ...modesOfParent(
    [
      "harmonic-minor",
      "locrian-natural-6",
      "ionian-augmented",
      "dorian-sharp-4",
      "phrygian-dominant",
      "lydian-sharp-2",
      "ultralocrian",
    ],
    [0, 2, 3, 5, 7, 8, 11],
  ),
  ...modesOfParent(
    [
      "harmonic-major",
      "dorian-b5",
      "phrygian-b4",
      "lydian-b3",
      "mixolydian-b2",
      "lydian-augmented-sharp-2",
      "locrian-bb7",
    ],
    [0, 2, 4, 5, 7, 8, 11],
  ),
  ["double-harmonic", [0, 1, 4, 5, 7, 8, 11]],
  ["hungarian-minor", [0, 2, 3, 6, 7, 8, 11]],
]);

/**
 * Spell a pitch class in a key. Notes of the key's scale take the scale's
 * letter-arithmetic spelling (F sharp major has E sharp, never F). Chromatic
 * notes outside the scale use flats when the key's signature is flat and
 * sharps otherwise. Always returns a fresh object. Domain: a finite number;
 * any finite input is rounded and reduced modulo 12 (13 is 1, -1 is 11).
 * Non-finite input (NaN, Infinity) is outside the domain and falls back to C.
 */
export function spell(key: Key, pitchClass: PitchClass): NoteName {
  const intervals = KEY_MODE_INTERVALS.get(key.mode);
  const r = intervals === undefined ? undefined : spellSevenNote(key.tonic, intervals);
  let direction: number = key.tonic.accidental;
  if (r?.ok === true) {
    const hit = r.value.find((x) => pc(x) === pitchClass);
    if (hit !== undefined) return hit;
    const sum = r.value.reduce((s, x) => s + x.accidental, 0);
    direction = sum !== 0 ? sum : key.tonic.accidental;
  }
  const table = direction < 0 ? FLAT_NAMES : SHARP_NAMES;
  const name = table[mod12(Math.round(pitchClass))] ?? { letter: "C", accidental: 0 };
  return { letter: name.letter, accidental: name.accidental };
}

/**
 * The key that names the notes of `scale` on the tonic of `key`: `key` itself
 * while its mode holds all of the scale, as A minor holds its pentatonic.
 * Otherwise the scale's own mode when it has seven notes (D major is D E F#,
 * also where the key is D minor), and for the others minor or major by the
 * third. Never throws.
 */
export function spellingKey(key: Key, scale: ScaleId | undefined): Key {
  if (scale === undefined || scale === key.mode) return key;
  const intervals = SCALES[scale].intervals;
  const own = KEY_MODE_INTERVALS.get(key.mode);
  if (own !== undefined && intervals.every((i) => own.includes(i))) return key;
  if (KEY_MODE_INTERVALS.has(scale)) return { tonic: key.tonic, mode: scale as KeyMode };
  return { tonic: key.tonic, mode: intervals.includes(3) && !intervals.includes(4) ? "aeolian" : "ionian" };
}

/**
 * Letter steps above the root (0 root, 1 second/ninth, 2 third, 3 fourth/
 * eleventh, 4 fifth, 5 sixth/thirteenth, 6 seventh) for a chord tone given
 * in semitones. `ChordDef` carries only semitones, so interval numbers are
 * derived by this rule (no contract change needed):
 * - 1 is a b9 (second), 2 a 2nd/9th, 3 a b3 (or #9 at 15), 4 a 3rd, 5 a 4th/11th.
 * - 6 is a b5, except #11 when the chord also has a perfect fifth.
 * - 7 is the 5th.
 * - 8 is a b13/b6 when the chord has a perfect fifth or the tone is an
 *   extension (20); otherwise #5 with a major third, else b6.
 * - 9 is a 6th/13th, except bb7 in a diminished seventh (b3 and b5, no 5th).
 * - 10 is b7 and 11 is 7.
 * Tones of 12 or more use the same rule on the tone minus whole octaves.
 */
function letterSteps(semis: number, all: readonly number[]): number {
  const n = mod12(semis);
  const ext = semis >= 12;
  const mods = all.map(mod12);
  const hasFifth = mods.includes(7);
  switch (n) {
    case 0:
      return 0;
    case 1:
    case 2:
      return 1;
    case 3:
      return ext ? 1 : 2;
    case 4:
      return 2;
    case 5:
      return 3;
    case 6:
      return hasFifth ? 3 : 4;
    case 7:
      return 4;
    case 8:
      return ext || hasFifth ? 5 : mods.includes(4) ? 4 : 5;
    case 9:
      return mods.includes(3) && mods.includes(6) && !hasFifth ? 6 : 5;
    default:
      return 6;
  }
}

/**
 * Spell a chord from its root by interval number: a b7 is always a seventh
 * above the root's letter, so C sharp dominant seven is C# E# G# B.
 */
export function spellChord(root: NoteName, chordDef: ChordDef): Result<NoteName[], SpellFailure> {
  if (!validIntervals(chordDef.intervals)) return fail("invalid-definition");
  const start = letterIndex(root.letter);
  const base = pc(root);
  const out: NoteName[] = [];
  for (const semis of chordDef.intervals) {
    const index = start + letterSteps(semis, chordDef.intervals);
    const accidental = accidentalFor(index, base + semis);
    const letter = LETTERS[index % 7];
    if (accidental === undefined || letter === undefined) {
      return fail("unspellable", `${semis} semitones above the root needs more than a double accidental`);
    }
    out.push({ letter, accidental });
  }
  return { ok: true, value: out };
}

/**
 * Move a note by a whole number of semitones (rounded) and spell the result
 * in `key`. Only the pitch class is kept, so the octave is the caller's.
 * Domain: `semitones` is finite; non-finite input is outside the domain and
 * yields C (see `spell`).
 */
export function transposeNote(note: NoteName, semitones: number, key: Key): NoteName {
  return spell(key, toPc(pc(note) + semitones));
}
