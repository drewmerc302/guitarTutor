import type { ChordSymbol, DegreeLabel, Finger, Key } from "@gt/contracts";
import { CHORDS } from "@gt/theory";
import { keyText, noteText } from "./util.js";

const ACCIDENTAL_WORDS: Readonly<Record<string, string>> = {
  "#": "sharp",
  "##": "double sharp",
  b: "flat",
  bb: "double flat",
};

const ORDINALS: Readonly<Record<number, string>> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  6: "sixth",
  7: "seventh",
  8: "eighth",
  9: "ninth",
  10: "tenth",
  11: "eleventh",
  12: "twelfth",
  13: "thirteenth",
};

const FINGER_WORDS: Readonly<Record<number, string>> = {
  1: "index finger",
  2: "middle finger",
  3: "ring finger",
  4: "little finger",
};

/** A note name as speech: "F#" reads "F sharp", "Bb" reads "B flat". */
export function spokenNote(text: string): string {
  const letter = text.slice(0, 1);
  const marks = text.slice(1);
  const word = ACCIDENTAL_WORDS[marks];
  return word === undefined ? letter : `${letter} ${word}`;
}

/** A degree label as speech: "4" reads "fourth", "b3" reads "flat third", "1" reads "root". */
export function spokenDegree(label: DegreeLabel): string {
  const m = /^(bb|b|##|#)?(\d+)$/.exec(label);
  if (m === null) return "";
  const n = Number(m[2]);
  const mark = m[1] === undefined ? "" : `${ACCIDENTAL_WORDS[m[1]] ?? ""} `;
  if (n === 1 && mark === "") return "root";
  return `${mark}${ORDINALS[n] ?? "note"}`;
}

/** What a degree is relative to, as speech: "B minor" for a key, "C major chord" for a chord. */
export function spokenKey(key: Key): string {
  const words = keyText(key).split(" ");
  return [spokenNote(words[0] ?? ""), ...words.slice(1)].join(" ");
}

export function spokenChord(chord: ChordSymbol): string {
  const root = spokenNote(noteText(chord.root));
  const family = CHORDS[chord.quality].family;
  return `${root} ${family} chord`;
}

export function spokenFinger(finger: Finger | undefined): string | undefined {
  return finger === undefined ? undefined : FINGER_WORDS[finger];
}

/** Parts of a marker description, joined as "E, string 3, fret 9, fourth of B minor, ring finger". */
export interface A11yParts {
  note: string;
  string: number;
  fret: number;
  /** Degree phrase already spoken, for example "fourth of B minor". */
  degree?: string;
  finger?: Finger;
  /** Trailing qualifier such as "bend target". */
  extra?: string;
}

export function a11yLabel(p: A11yParts): string {
  const parts = [spokenNote(p.note), `string ${p.string}`, p.fret === 0 ? "open" : `fret ${p.fret}`];
  if (p.degree !== undefined && p.degree !== "") parts.push(p.degree);
  const finger = spokenFinger(p.finger);
  if (finger !== undefined) parts.push(finger);
  if (p.extra !== undefined) parts.push(p.extra);
  return parts.join(", ");
}
