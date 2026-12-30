/** One interval on the neck: its name, what it is good for, and how it lies under the hand from each string. */

import type { ChordDiagramVM, DegreeLabel, Instrument, PitchClass, StringNumber } from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import type { Cell } from "./sound";

interface IntervalWords {
  /** The degree as the list numbers it: the octave is the 8. */
  number: string;
  /** "Perfect fifth". */
  name: string;
  /** What it is good for, one short sentence. */
  use: string;
}

/** By semitones above the root; the root itself stands for its octave. */
const WORDS: readonly IntervalWords[] = [
  { number: "8", name: "Octave", use: "It is the same note again, higher." },
  { number: "b2", name: "Minor second", use: "It is the smallest step there is." },
  { number: "2", name: "Major second", use: "It is a whole step, the most common one in a scale." },
  { number: "b3", name: "Minor third", use: "It makes a chord minor." },
  { number: "3", name: "Major third", use: "It makes a chord major." },
  { number: "4", name: "Perfect fourth", use: "Most strings of the guitar are tuned a fourth apart." },
  { number: "b5", name: "Flat fifth", use: "It is the blue note of the blues scale." },
  { number: "5", name: "Perfect fifth", use: "With the root it is a power chord." },
  { number: "b6", name: "Minor sixth", use: "It gives the natural minor scale its dark sound." },
  { number: "6", name: "Major sixth", use: "A blues shuffle rocks between it and the fifth." },
  { number: "b7", name: "Minor seventh", use: "It turns a major chord into a 7." },
  { number: "7", name: "Major seventh", use: "It turns a major chord into a maj7." },
];

export const intervalWords = (semitones: number): IntervalWords => WORDS[semitones] as IntervalWords;

/** "a perfect fifth", "an octave". */
export function withArticle(name: string): string {
  const low = name.toLowerCase();
  return `${/^[aeiou]/.test(low) ? "an" : "a"} ${low}`;
}

/** The semitones of a set that is the root and one other note, or the root alone, which is its octave; `null` for any other set. */
export function oneInterval(semitones: readonly number[]): number | null {
  if (!semitones.includes(0) || semitones.length > 2) return null;
  return semitones.find((s) => s !== 0) ?? 0;
}

/** The root and the note of the interval, where a hand finds them together. */
export interface Pair {
  root: Cell;
  note: Cell;
}

/** How much further away a note on another string counts, in frets, for every string that is skipped. */
const SKIP_COST = 1.5;
/** Frets a hand spans from the root. */
const REACH = 4;

/**
 * The interval from a root on each string, the lowest string first: the note is the one nearest to the root, on the same
 * string or a higher one, and the root is the lowest on its string that leaves the note on the neck.
 */
export function pairsOf(inst: Instrument, root: PitchClass, semitones: number): readonly Pair[] {
  const up = semitones === 0 ? 12 : semitones;
  const midi = (string: number, fret: number): number | null => {
    const r = noteAt(inst, string as StringNumber, fret);
    return r.ok ? r.value : null;
  };
  const out: Pair[] = [];
  for (let string = inst.tuning.length; string >= 1; string--) {
    const open = midi(string, 0);
    if (open === null) continue;
    const lowest = (root - (open % 12) + 12) % 12;
    // How far the note is from the root's fret on this string and each one above it.
    const ways = Array.from({ length: string }, (_, skipped) => string - skipped).flatMap((to) => {
      const other = midi(to, 0);
      if (other === null) return [];
      const by = up + open - other;
      return Math.abs(by) > REACH ? [] : [{ to, by, cost: Math.abs(by) + SKIP_COST * Math.max(0, string - to - 1) }];
    });
    const best = ways.sort((a, b) => a.cost - b.cost || b.to - a.to)[0];
    if (best === undefined) continue;
    const fret = lowest + best.by < 0 ? lowest + 12 : lowest;
    if (midi(string, fret) === null || midi(best.to, fret + best.by) === null) continue;
    out.push({ root: { string, fret }, note: { string: best.to, fret: fret + best.by } });
  }
  return out;
}

/** Fret rows of a box at the least. */
const ROWS = 4;

/** The pair as a box: from the nut where an open string is in it, else from its lower fret. */
export function pairDiagram({ root, note }: Pair, strings: number, name: string, index: number, count: number): ChordDiagramVM {
  const cells = [root, note];
  const [low, high] = [Math.min(root.fret, note.fret), Math.max(root.fret, note.fret)];
  const baseFret = Math.max(1, low);
  return {
    name,
    strings,
    baseFret,
    rows: Math.max(ROWS, high - baseFret + 1),
    dots: cells.flatMap((c, i) => (c.fret === 0 ? [] : [{ string: c.string as StringNumber, row: c.fret - baseFret + 1, role: i === 0 ? ("root" as const) : ("fifth" as const), isRoot: i === 0 }])),
    barres: [],
    open: cells.filter((c) => c.fret === 0).map((c) => c.string as StringNumber),
    muted: [],
    index,
    count,
  };
}

const fretsWords = (n: number): string => `${String(n)} fret${n === 1 ? "" : "s"}`;
const ACROSS = ["", " on the next string", " and two strings over", " and three strings over"];

/** Where the note is from the root: "7 frets up the same string, or 2 frets up on the next string." */
export function pairWords({ root, note }: Pair, semitones: number): string {
  const same = `${fretsWords(semitones === 0 ? 12 : semitones)} up the same string`;
  const over = root.string - note.string;
  if (over === 0) return `${same}.`;
  const by = note.fret - root.fret;
  const where = by === 0 ? "at the same fret" : `${fretsWords(Math.abs(by))} ${by > 0 ? "up" : "back"}`;
  return `${same}, or ${where}${ACROSS[over] ?? ` and ${String(over)} strings over`}.`;
}

/** The degree whose note is so many semitones over the root, in the words of a set: the octave is the root alone. */
export const setOf = (degree: DegreeLabel): readonly DegreeLabel[] => (degree === "1" ? ["1"] : ["1", degree]);
