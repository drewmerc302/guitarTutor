/** Names and lookups over the theory tables that more than one part of the session needs. */

import type { ArpeggioQualityId, ChordQualityId, ChordSymbol, DegreeLabel, Instrument, Key, KeyMode, Lens, LensBase, NoteName, PitchClass, ScaleId, TriadQualityId } from "@gt/contracts";
import { CHORDS, SCALES, parentOf, parseChord, pc, spell } from "@gt/theory";
import type { Option, TypeList } from "./types";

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

const MIDI_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** The name of a pitch without its octave, with sharps. */
export const midiLetter = (midi: number): string => MIDI_NAMES[midi % 12] ?? "";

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

/** A lens on nothing but the key, with the app's usual labels and colors. */
export const plainLens = (key: Key): LensBase => ({ key, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false });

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

const LETTERS = "CDEFGAB";

/** The note at a degree over a root, with the letter its number asks for: the 3 of D is F#, its b3 is F. One that would need a double sharp or flat has the name the key gives it. */
export function noteAtDegree(key: Key, degree: string): NoteName {
  const pitch = mod12(pc(key.tonic) + (semitonesOf(degree) ?? 0));
  const at = (LETTERS.indexOf(key.tonic.letter) + Number(/\d+/.exec(degree)?.[0] ?? 1) - 1) % 7;
  const letter = (LETTERS[at] ?? "C") as NoteName["letter"];
  const accidental = mod12(pitch - (NATURAL[at] ?? 0) + 6) - 6;
  return Math.abs(accidental) > 1 ? spell(key, pitch) : { letter, accidental: accidental as NoteName["accidental"] };
}

const CHORD_DEGREES: Record<number, DegreeLabel> = {
  0: "1", 1: "b2", 2: "2", 3: "b3", 4: "3", 5: "4", 6: "b5", 7: "5", 8: "#5", 9: "6", 10: "b7", 11: "7",
  13: "b9", 14: "9", 15: "#9", 17: "11", 18: "#11", 20: "b13", 21: "13",
};

/** The formula of a chord. */
export const chordDegrees = (q: ChordQualityId): DegreeLabel[] =>
  CHORDS[q].intervals.map((i) => (q === "dim7" && i === 9 ? "bb7" : (CHORD_DEGREES[i] ?? (String(i) as DegreeLabel))));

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
export function without(lens: Lens, ...fields: "position"[]): Lens {
  const copy = { ...lens };
  for (const field of fields) delete copy[field];
  return copy;
}

/** Fret numbers the neck of an instrument covers. */
export const wholeNeck = (inst: Instrument): { loFret: number; hiFret: number } => ({ loFret: 0, hiFret: inst.frets });

// ---------------------------------------------------------------------------
// The root row and the types (UX-09b)

/** Whether the third of these intervals is a minor one. */
const isMinor = (intervals: readonly number[]): boolean => intervals.includes(3) && !intervals.includes(4);
export const minorScale = (id: ScaleId): boolean => isMinor(SCALES[id].intervals);
export const minorChord = (id: ChordQualityId): boolean => isMinor(CHORDS[id].intervals.map((i) => i % 12));

/** The names a minor key goes by in place of Db and Ab, which would need seven flats and more. */
const MINOR_NAMES: ReadonlyMap<number, NoteName> = new Map([
  [1, { letter: "C", accidental: 1 }],
  [8, { letter: "G", accidental: 1 }],
]);

/** The usual name of a key or a root: Db and Ab for a major one, C# and G# for a minor one, and Eb, F# and Bb for both. */
export function usualRoot(at: PitchClass, minor: boolean): { note: NoteName; label: string } {
  const note = (minor ? MINOR_NAMES.get(at) : undefined) ?? USUAL.get(at)?.note ?? { letter: "C", accidental: 0 };
  return { note, label: noteText(note) };
}

/** The twelve roots in one row, C to B, by their usual names; the one that is chosen keeps the name it has. */
export function rootRow(chosen: NoteName, minor: boolean): { note: NoteName; label: string; on: boolean }[] {
  const root = pc(chosen);
  return Array.from({ length: 12 }, (_, i) => (i === root ? { note: chosen, label: noteText(chosen), on: true } : { ...usualRoot(mod12(i), minor), on: false }));
}

/** The twelve keys round the circle of fifths, by their usual names in this mode; the one that is chosen keeps the name it has. */
export function tonicsOf({ tonic, mode }: Key): { note: NoteName; label: string }[] {
  const chosen = pc(tonic);
  return TONICS.map(({ note }) => (pc(note) === chosen ? { note: tonic, label: noteText(tonic) } : usualRoot(pc(note), minorScale(mode))));
}

/** The words the app gives its scales where a catalogue name would read as theory: "Major" and "Natural minor" (UX-12e), and "Blues" for the one a guitarist means. */
const SCALE_WORDS: Partial<Record<ScaleId, string>> = { ionian: "Major", aeolian: "Natural minor", "minor-blues": "Blues" };

/** What a person reads for a scale. */
export const scaleWords = (id: ScaleId): string => SCALE_WORDS[id] ?? SCALES[id].name;

/** The chord types a guitarist reaches for first, one tap each. */
const EVERYDAY_CHORDS: readonly ChordQualityId[] = ["maj", "m", "7", "m7", "maj7", "sus4", "dim"];
const EVERYDAY_SCALES: readonly ScaleId[] = ["ionian", "aeolian", "minor-pentatonic", "major-pentatonic", "minor-blues"];

/** Headings for the scales that are not everyday, by where they come from. */
const SCALE_HEADINGS: readonly { heading: string; has(id: ScaleId): boolean }[] = [
  { heading: "Modes of the major scale", has: (id) => SCALES[id].parent?.scale === "ionian" },
  { heading: "Pentatonic and blues", has: (id) => /pentatonic|blues/.test(id) },
  { heading: "Melodic minor and its modes", has: (id) => SCALES[id].parent?.scale === "melodic-minor" },
  { heading: "Harmonic minor and its modes", has: (id) => SCALES[id].parent?.scale === "harmonic-minor" },
  { heading: "Harmonic major and its modes", has: (id) => SCALES[id].parent?.scale === "harmonic-major" },
  { heading: "Other scales", has: () => true },
];

/** The scales as everyday ones and groups. */
export function scaleTypes(value: ScaleId): TypeList {
  const all = Object.keys(SCALES) as ScaleId[];
  const rest = all.filter((id) => !EVERYDAY_SCALES.includes(id));
  const taken = new Set<ScaleId>();
  const groups = SCALE_HEADINGS.flatMap(({ heading, has }) => {
    const mine = rest.filter((id) => !taken.has(id) && has(id));
    for (const id of mine) taken.add(id);
    return mine.length === 0 ? [] : [{ heading, options: mine.map((id) => ({ value: id as string, label: scaleWords(id) })) }];
  });
  return { everyday: EVERYDAY_SCALES.map((id) => ({ value: id as string, label: scaleWords(id) })), groups, value, count: all.length, rest: "list" };
}

/** The chord types of a lens as everyday ones, and the rest as one group (a chord's rest is the chart). */
export function chordTypes(options: readonly Option<ChordQualityId>[], value: ChordQualityId, rest: TypeList["rest"]): TypeList {
  const everyday = EVERYDAY_CHORDS.flatMap((q) => options.filter((o) => o.value === q));
  const others = options.filter((o) => !everyday.includes(o));
  return {
    everyday,
    groups: rest === "list" && others.length > 0 ? [{ heading: "All types", options: others }] : [],
    value,
    count: options.length,
    rest,
  };
}
