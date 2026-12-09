import type { Letter, NoteName, PitchClass } from "@gt/contracts";
import { pc } from "../notes/index.js";

/** Letters in ascending order from C. */
const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
/** Pitch class of each natural letter, same order as `LETTERS`. */
const NATURAL_PC: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

/** Semitones of the major scale above its tonic, degree 1 first. */
export const MAJOR_STEPS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function toPc(n: number): PitchClass {
  return mod12(Math.round(n)) as PitchClass;
}

/**
 * The note `letterSteps` letters and `semitones` semitones away from `from`,
 * spelled by letter arithmetic (a third above C is some kind of E). Returns
 * `undefined` when the spelling would need more than a double accidental.
 */
export function shiftNote(from: NoteName, letterSteps: number, semitones: number): NoteName | undefined {
  const index = (((LETTERS.indexOf(from.letter) + letterSteps) % 7) + 7) % 7;
  const letter = LETTERS[index] ?? "C";
  let accidental = mod12(pc(from) + semitones - (NATURAL_PC[index] ?? 0));
  if (accidental > 6) accidental -= 12;
  if (accidental < -2 || accidental > 2) return undefined;
  return { letter, accidental: accidental as NoteName["accidental"] };
}

/** Plain spelling of a pitch class: the natural, or the black key's flat or sharp name. */
export function plainName(pitchClass: number, flats: boolean): NoteName {
  const p = mod12(pitchClass);
  const natural = NATURAL_PC.indexOf(p);
  if (natural >= 0) return { letter: LETTERS[natural] ?? "C", accidental: 0 };
  const below = NATURAL_PC.indexOf(p - 1);
  const above = NATURAL_PC.indexOf(mod12(p + 1));
  return flats
    ? { letter: LETTERS[above] ?? "C", accidental: -1 }
    : { letter: LETTERS[below] ?? "C", accidental: 1 };
}
