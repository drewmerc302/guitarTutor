import type { ChordSymbol, DegreeLabel, NoteName, ScaleId } from "@gt/contracts";
import { CHORDS, SCALES, degreeLabels, pc } from "@gt/theory";

/** Pitch class arithmetic: always 0 to 11. */
export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

/** A spelled note as text: letter plus `#`, `##`, `b` or `bb`. */
export function noteText(n: NoteName): string {
  const mark = n.accidental > 0 ? "#".repeat(n.accidental) : "b".repeat(-n.accidental);
  return `${n.letter}${mark}`;
}

/** A chord as text: root, quality symbol and slash bass, for example `Am7` or `E/G#`. */
export function chordText(c: ChordSymbol): string {
  const bass = c.bass === undefined ? "" : `/${noteText(c.bass)}`;
  return `${noteText(c.root)}${CHORDS[c.quality].symbol}${bass}`;
}

/** Lower-case display name of a scale, for titles. */
export function scaleName(id: ScaleId): string {
  return SCALES[id].name.toLowerCase();
}

const CHROMATIC: readonly DegreeLabel[] = ["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"];

/** Labels of chord tones written an octave up, by semitones above the octave. */
const EXTENSION: Readonly<Record<number, DegreeLabel>> = {
  1: "b9",
  2: "9",
  3: "#9",
  5: "11",
  6: "#11",
  8: "b13",
  9: "13",
};

function chromatic(interval: number): DegreeLabel {
  return CHROMATIC[mod12(interval)] ?? "1";
}

/**
 * Degree of a tone `interval` semitones above the key's tonic: the label the
 * first of `scales` that holds it gives (so the blues note reads b5 in the
 * blues scale), else the chromatic label.
 */
export function keyDegree(interval: number, scales: readonly ScaleId[]): DegreeLabel {
  const i = mod12(interval);
  for (const id of scales) {
    const at = SCALES[id].intervals.indexOf(i);
    const label = at < 0 ? undefined : degreeLabels(id)[at];
    if (label !== undefined) return label;
  }
  return chromatic(i);
}

/**
 * Degree of a pitch class relative to a chord root. Chord tones read from the
 * quality's own interval (a ninth is 9, a sharp ninth #9, the diminished
 * seventh's bb7); anything else is the chromatic label.
 */
export function chordDegree(chord: ChordSymbol, pitchClass: number): DegreeLabel {
  const interval = mod12(pitchClass - pc(chord.root));
  const def = CHORDS[chord.quality];
  const raw = def.intervals.find((i) => mod12(i) === interval);
  if (raw !== undefined && raw >= 12) return EXTENSION[interval] ?? chromatic(interval);
  if (interval === 9 && def.id === "dim7") return "bb7";
  if (interval === 8 && def.intervals.includes(4) && !def.intervals.includes(7)) return "#5";
  return chromatic(interval);
}

/** A deep copy of plain data (objects, arrays, primitives). */
export function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => clone(v)) as T;
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = clone(v);
    return out as T;
  }
  return value;
}

/** Freezes a value and everything reachable from it. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
