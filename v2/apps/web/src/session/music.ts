/** Names and lookups over the theory tables that more than one part of the session needs. */

import type { ArpeggioQualityId, ChordQualityId, ChordSymbol, DegreeLabel, Instrument, Key, KeyMode, Lens, NoteName, PitchClass, ScaleId, TriadQualityId } from "@gt/contracts";
import { CHORDS, SCALES, parentOf, parseChord, pc, spell } from "@gt/theory";
import type { Option } from "./types";

const mod12 = (n: number): PitchClass => (((n % 12) + 12) % 12) as PitchClass;

const ACCIDENTALS: Record<number, string> = { [-2]: "bb", [-1]: "b", 0: "", 1: "#", 2: "##" };

export const noteText = (n: NoteName): string => `${n.letter}${ACCIDENTALS[n.accidental] ?? ""}`;

export const chordText = (c: ChordSymbol): string =>
  `${noteText(c.root)}${CHORDS[c.quality].symbol}${c.bass === undefined ? "" : `/${noteText(c.bass)}`}`;

/** The chord a player typed, or `undefined`. */
export function chordOf(text: string): ChordSymbol | undefined {
  const r = parseChord(text.trim());
  return r.ok ? r.value : undefined;
}

/** The twelve keys round the circle of fifths, named the usual way. */
export const TONICS: { note: NoteName; label: string }[] = (
  [["C"], ["G"], ["D"], ["A"], ["E"], ["B"], ["F", 1], ["D", -1], ["A", -1], ["E", -1], ["B", -1], ["F"]] as [NoteName["letter"], NoteName["accidental"]?][]
).map(([letter, accidental = 0]) => {
  const note: NoteName = { letter, accidental };
  return { note, label: noteText(note) };
});

/** The usual name of each pitch class: Bb, Eb, Ab, Db and F#, never A#, D#, G# or C#. */
const USUAL: ReadonlyMap<number, { note: NoteName; label: string }> = new Map(TONICS.map((t) => [pc(t.note), t]));

/**
 * Twelve roots round the circle of fifths from the key's own note: the second
 * is a fifth above it, the third a fifth above that. The notes of the key are
 * spelled as the key spells them (D# in E major); any other note takes the
 * usual name (Bb, Eb, Ab, Db, F#).
 */
export function rootsOf(key: Key): { note: NoteName; label: string }[] {
  const tonic = pc(key.tonic);
  const inKey = new Set(SCALES[key.mode].intervals.map((i) => mod12(tonic + i)));
  return Array.from({ length: 12 }, (_, i) => {
    const at = mod12(tonic + ((7 * i) % 12));
    const usual = USUAL.get(at);
    if (inKey.has(at) || usual === undefined) {
      const note = spell(key, at);
      return { note, label: noteText(note) };
    }
    return usual;
  });
}

/** The two common modes by the names the bar gives them ("A minor"), not as Ionian and Aeolian (UX-12e). */
const MODE_NAMES: Partial<Record<KeyMode, string>> = { ionian: "Major", aeolian: "Minor" };

/** The modes a key can have: the seven-note scales, common ones first. */
export const MODES: Option<KeyMode>[] = (Object.values(SCALES).filter((s) => s.intervals.length === 7) as { id: KeyMode; name: string }[])
  .map((s) => ({ value: s.id, label: MODE_NAMES[s.id] ?? s.name }))
  .sort((a, b) => Number(b.value === "aeolian") - Number(a.value === "aeolian"))
  .sort((a, b) => Number(b.value === "ionian") - Number(a.value === "ionian"));

const QUALITY_NAMES: Partial<Record<ChordQualityId, string>> = { maj: "major", m: "minor", "5": "5 (power chord)" };
const optionsOf = <Q extends ChordQualityId>(ids: readonly Q[]): Option<Q>[] =>
  ids.map((value) => ({ value, label: QUALITY_NAMES[value] ?? CHORDS[value].symbol }));

export const TRIADS: Option<TriadQualityId>[] = optionsOf(["maj", "m", "dim", "aug", "sus2", "sus4"]);
export const ARPEGGIOS: Option<ArpeggioQualityId>[] = optionsOf(["maj", "m", "maj7", "m7", "7", "dim", "aug", "m7b5", "dim7"]);
export const QUALITIES: Option<ChordQualityId>[] = optionsOf(Object.keys(CHORDS) as ChordQualityId[]);

export const isTriad = (q: ChordQualityId): q is TriadQualityId => TRIADS.some((o) => o.value === q);
export const isArpeggio = (q: ChordQualityId): q is ArpeggioQualityId => ARPEGGIOS.some((o) => o.value === q);

// ---------------------------------------------------------------------------
// Degrees

/** The twelve intervals by semitones above the root. */
export const INTERVALS: readonly DegreeLabel[] = ["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"];

const NATURAL = [0, 2, 4, 5, 7, 9, 11];

/** Semitones above the root of a degree ("b3", "#11"), within the octave, or `undefined` when it is not one. */
export function semitonesOf(degree: string): number | undefined {
  const m = /^(bb|b|##|#)?(\d{1,2})$/.exec(degree);
  const number = Number(m?.[2]);
  if (m === null || number < 1 || number > 13) return undefined;
  const shift = { bb: -2, b: -1, "": 0, "#": 1, "##": 2 }[m[1] ?? ""] ?? 0;
  return mod12((NATURAL[(number - 1) % 7] ?? 0) + shift);
}

const CHORD_DEGREES: Record<number, DegreeLabel> = {
  0: "1", 1: "b2", 2: "2", 3: "b3", 4: "3", 5: "4", 6: "b5", 7: "5", 8: "#5", 9: "6", 10: "b7", 11: "7",
  13: "b9", 14: "9", 15: "#9", 17: "11", 18: "#11", 20: "b13", 21: "13",
};

/** The formula of a chord. */
export const chordDegrees = (q: ChordQualityId): DegreeLabel[] =>
  CHORDS[q].intervals.map((i) => (q === "dim7" && i === 9 ? "bb7" : (CHORD_DEGREES[i] ?? (String(i) as DegreeLabel))));

/** A typed filter such as "b3, 5, root" as semitones, or the word that is not an interval. */
export function parseIntervals(text: string): { ok: true; semitones: number[] } | { ok: false; word: string } {
  const words = text.toLowerCase().split(/[\s,;]+/).filter((w) => w !== "");
  const semitones = new Set<number>();
  for (const word of words) {
    const s = word === "root" || word === "r" ? 0 : semitonesOf(word);
    if (s === undefined) return { ok: false, word };
    semitones.add(s);
  }
  return { ok: true, semitones: [...semitones].sort((a, b) => a - b) };
}

/** The scale with the fewest notes that holds all of these intervals, or `undefined`. */
export function scaleHolding(semitones: readonly number[]): ScaleId | undefined {
  return Object.values(SCALES)
    .filter((s) => semitones.every((x) => s.intervals.includes(x)))
    .sort((a, b) => a.intervals.length - b.intervals.length)[0]?.id;
}

/** "G major" for the Dorian of A; `null` for a scale that is not a mode of another. */
export function parentScaleOf(key: Key, scale: ScaleId): string | null {
  const parent = parentOf(scale);
  if (parent === undefined || parent.degree === 1) return null;
  const def = SCALES[parent.scale];
  const tonic = mod12(pc(key.tonic) - (def.intervals[parent.degree - 1] ?? 0));
  return `${noteText(spell({ tonic: key.tonic, mode: key.mode }, tonic))} ${def.name}`;
}

/** A lens without some of its optional fields. */
export function without(lens: Lens, ...fields: ("overlay" | "position" | "scale")[]): Lens {
  const copy = { ...lens };
  for (const field of fields) delete copy[field];
  return copy;
}

/** Fret numbers the neck of an instrument covers. */
export const wholeNeck = (inst: Instrument): { loFret: number; hiFret: number } => ({ loFret: 0, hiFret: inst.frets });
