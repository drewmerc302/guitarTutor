/**
 * Theory types: notes, spelling, intervals, scales, chords and harmony
 * (03 sections 1.1 to 1.4, 02 section 4.2).
 */

// ---------------------------------------------------------------------------
// Units and notes
// ---------------------------------------------------------------------------

/**
 * A pitch class: semitones above C, 0 to 11.
 * @public
 */
export type PitchClass = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

/**
 * A MIDI note number (60 is middle C). Integer for fretted notes.
 * @public
 */
export type MidiNote = number;

/**
 * A pitch distance in semitones. Fractional values are allowed (a full bend is
 * 2.0, a quarter-tone bend is 0.5).
 * @public
 */
export type Semitones = number;

/**
 * A note letter.
 * @public
 */
export type Letter = "A" | "B" | "C" | "D" | "E" | "F" | "G";

/**
 * An accidental as a signed semitone offset from the natural letter:
 * -2 double flat, -1 flat, 0 natural, 1 sharp, 2 double sharp.
 * @public
 */
export type Accidental = -2 | -1 | 0 | 1 | 2;

/**
 * A spelled note without octave: a letter plus an accidental. F sharp is
 * `{letter: 'F', accidental: 1}`; E sharp and F are different `NoteName`s with
 * the same pitch class. Spelling is by letter arithmetic from the key, never
 * from a fixed sharp or flat table (02 section 4.1).
 * @public
 */
export interface NoteName {
  letter: Letter;
  accidental: Accidental;
}

/**
 * A scale degree written for display relative to a tonic or chord root: an
 * optional accidental prefix and a degree number, for example `1`, `b3`, `#4`,
 * `bb7`, `9`. Used for every degree label in frames and view-models.
 * @public
 */
export type DegreeLabel = `${"" | "b" | "bb" | "#" | "##"}${number}`;

/**
 * A scale degree number of a seven-note scale, 1 to 7.
 * @public
 */
export type ScaleDegreeNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Failure codes of `parseNote` (TH-SP-8).
 * @public
 */
export type NoteParseFailure = "empty-input" | "unrecognised-note";

// ---------------------------------------------------------------------------
// Scales
// ---------------------------------------------------------------------------

/**
 * The seven modes of the major scale.
 * @public
 */
export type MajorModeId =
  | "ionian"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "aeolian"
  | "locrian";

/**
 * The seven modes of melodic minor (ascending form), in degree order.
 * @public
 */
export type MelodicMinorModeId =
  | "melodic-minor"
  | "dorian-b2"
  | "lydian-augmented"
  | "lydian-dominant"
  | "mixolydian-b6"
  | "locrian-natural-2"
  | "altered";

/**
 * The seven modes of harmonic minor, in degree order.
 * @public
 */
export type HarmonicMinorModeId =
  | "harmonic-minor"
  | "locrian-natural-6"
  | "ionian-augmented"
  | "dorian-sharp-4"
  | "phrygian-dominant"
  | "lydian-sharp-2"
  | "ultralocrian";

/**
 * The seven modes of harmonic major, in degree order.
 * @public
 */
export type HarmonicMajorModeId =
  | "harmonic-major"
  | "dorian-b5"
  | "phrygian-b4"
  | "lydian-b3"
  | "mixolydian-b2"
  | "lydian-augmented-sharp-2"
  | "locrian-bb7";

/**
 * Every mode of the four parent scales (28 ids).
 * @public
 */
export type ModeScaleId =
  | MajorModeId
  | MelodicMinorModeId
  | HarmonicMinorModeId
  | HarmonicMajorModeId;

/**
 * The four parent scales whose rotations are modes. A mode's
 * `ScaleDef.parent.scale` is one of these.
 * @public
 */
export type ParentScaleId = "ionian" | "melodic-minor" | "harmonic-minor" | "harmonic-major";

/**
 * The two pentatonic scales.
 * @public
 */
export type PentatonicScaleId = "major-pentatonic" | "minor-pentatonic";

/**
 * Pentatonic and blues scales.
 * @public
 */
export type PentatonicFamilyScaleId = PentatonicScaleId | "major-blues" | "minor-blues";

/**
 * Symmetric scales: whole tone, both diminished scales, augmented.
 * @public
 */
export type SymmetricScaleId =
  | "whole-tone"
  | "diminished-half-whole"
  | "diminished-whole-half"
  | "augmented";

/**
 * The small exotic set.
 * @public
 */
export type ExoticScaleId =
  | "double-harmonic"
  | "hungarian-minor"
  | "hirajoshi"
  | "in-sen"
  | "bebop-dominant";

/**
 * Identifier of a scale catalogue entry: exactly the 41 entries of 03 section
 * 1.2. Ids are our own kebab-case names.
 * @public
 */
export type ScaleId = ModeScaleId | PentatonicFamilyScaleId | SymmetricScaleId | ExoticScaleId;

/**
 * The catalogue's seven-note scales: the 28 modes plus double harmonic and
 * Hungarian minor. These spell by letter arithmetic (one letter per degree)
 * and can be harmonised by stacking thirds.
 * @public
 */
export type SevenNoteScaleId = ModeScaleId | "double-harmonic" | "hungarian-minor";

/**
 * Where a mode sits inside its parent scale.
 * @public
 */
export interface ScaleParent {
  scale: ParentScaleId;
  /** The parent degree the mode starts on, 1 to 7 (Dorian is degree 2 of ionian). */
  degree: ScaleDegreeNumber;
}

/**
 * One scale catalogue entry (03 section 1.2). The catalogue itself
 * (`SCALES`) is runtime data and lives in `theory`, not here.
 * @public
 */
export interface ScaleDef {
  id: ScaleId;
  /** Display name, written by us, for example "Dorian" or "Minor pentatonic". */
  name: string;
  /** Other names the scale is known by. Empty when there are none. */
  aliases: string[];
  /** Semitones above the tonic, ascending, starting with 0, each 0 to 11. */
  intervals: number[];
  /** Present when the scale is a mode of a parent scale. */
  parent?: ScaleParent;
  /** Semitones above the tonic of the tone or tones that define the scale's colour (Lydian: `[6]`). */
  characteristic?: number[];
  /** One mood word, written by us. */
  mood?: string;
  /** Chord qualities the scale fits over when built on the chord's root. */
  fitsChords?: ChordQualityId[];
}

/**
 * A pentatonic contained in a seven-note scale, returned by
 * `pentatonicsWithin`.
 * @public
 */
export interface PentatonicWithin {
  scale: PentatonicScaleId;
  /** Degree of the seven-note scale that the pentatonic's root sits on. */
  degree: ScaleDegreeNumber;
  /** Semitones from the seven-note scale's tonic to the pentatonic's root. */
  offset: number;
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

/**
 * The mode of a key. Decision: a key's mode is any seven-note catalogue scale,
 * so modal keys (D Dorian) and spelling by letter arithmetic both work. Major
 * is `'ionian'` and natural minor is `'aeolian'`; there are no separate
 * `'major'` and `'minor'` ids. `detectKey` only ever returns those two (24
 * keys), see {@link MajorMinorMode}.
 * @public
 */
export type KeyMode = SevenNoteScaleId;

/**
 * The two modes `detectKey` chooses between.
 * @public
 */
export type MajorMinorMode = "ionian" | "aeolian";

/**
 * A key: tonic plus mode.
 * @public
 */
export interface Key {
  tonic: NoteName;
  mode: KeyMode;
}

// ---------------------------------------------------------------------------
// Chords
// ---------------------------------------------------------------------------

/**
 * Identifier of a chord quality: exactly the 30 qualities of 03 section 1.3.
 * The tokens `M`, `min`, `-`, `o`, `+` and `ø` are parse aliases accepted by
 * `parseChord`, not ids.
 * @public
 */
export type ChordQualityId =
  | "maj"
  | "m"
  | "dim"
  | "aug"
  | "sus2"
  | "sus4"
  | "5"
  | "6"
  | "m6"
  | "6/9"
  | "7"
  | "maj7"
  | "m7"
  | "m7b5"
  | "dim7"
  | "mMaj7"
  | "9"
  | "maj9"
  | "m9"
  | "11"
  | "m11"
  | "13"
  | "add9"
  | "madd9"
  | "7sus4"
  | "7b9"
  | "7#9"
  | "7#11"
  | "7b13"
  | "7alt";

/**
 * Broad family of a chord quality, used for grouping in pickers and for the
 * dominant-tritone rule in `scalesForChord`.
 * @public
 */
export type ChordFamily =
  | "major"
  | "minor"
  | "dominant"
  | "diminished"
  | "augmented"
  | "suspended"
  | "power";

/**
 * One chord quality definition (`CHORDS` is runtime data in `theory`).
 * @public
 */
export interface ChordDef {
  id: ChordQualityId;
  /** Display suffix after the root, for example `m7b5`; empty string for major. */
  symbol: string;
  /** Semitones above the root, ascending, starting with 0. May exceed 11 for extensions. */
  intervals: number[];
  /** Intervals (members of `intervals`) that a voicing may drop, the perfect fifth first. */
  optional?: number[];
  family: ChordFamily;
}

/**
 * A chord: root, quality and optional slash bass.
 * @public
 */
export interface ChordSymbol {
  root: NoteName;
  quality: ChordQualityId;
  bass?: NoteName;
}

/**
 * Failure codes of `parseChord`, which returns
 * `Result<ChordSymbol, ChordParseFailure>`. The parser keeps the quality it
 * read and never folds an extended chord down to its triad.
 * @public
 */
export type ChordParseFailure =
  | "empty-input"
  | "unrecognised-root"
  | "unrecognised-quality"
  | "unrecognised-bass";

/**
 * Role of a chord tone relative to the chord root. Anything that is not the
 * root, third, fifth or seventh (sixths, ninths, elevenths, thirteenths, the
 * second or fourth of a suspended chord) is `'extension'`.
 * @public
 */
export type ChordToneRole = "root" | "third" | "fifth" | "seventh" | "extension";

/**
 * How a candidate name matched the pitch classes in `nameChord`, best first.
 * @public
 */
export type ChordMatchKind = "exact" | "no-fifth" | "inversion";

/**
 * One candidate name for a pitch-class set.
 * @public
 */
export interface ChordNameCandidate {
  /** The chord; `bass` is set (slash notation) when the given bass is not the root. */
  chord: ChordSymbol;
  match: ChordMatchKind;
  /** Higher is better. Comparable only within one `nameChord` call. */
  score: number;
}

/**
 * Options for `nameChord`.
 * @public
 */
export interface NameChordOptions {
  /** Lowest sounding pitch class; produces slash notation when it is not the root. */
  bass?: PitchClass;
  /** Key used to spell the root; without it roots are spelled by fewest accidentals. */
  key?: Key;
}

/**
 * Result of `nameChord`: the best name plus alternatives, best first.
 * @public
 */
export interface NameChordResult {
  best: ChordNameCandidate;
  alternatives: ChordNameCandidate[];
}

/**
 * Failure codes of `nameChord`.
 * @public
 */
export type NameChordFailure = "too-few-tones" | "no-candidates";

/**
 * How far `harmonise` stacks thirds on each degree.
 * @public
 */
export type HarmonyLevel = "triad" | "seventh" | "ninth" | "eleventh" | "thirteenth";

/**
 * One diatonic chord produced by `harmonise`. Above `seventh` a stack of
 * thirds can fall outside the 30 named qualities (iii at `ninth` in ionian,
 * I at `eleventh`), so the stack itself is always given and the name only
 * when one exists; `harmonise` stays total (02 section 3, rule 5).
 * @public
 */
export interface HarmonisedChord {
  degree: ScaleDegreeNumber;
  /** Root of the stack: the scale's note on `degree`, spelled by the key. */
  root: NoteName;
  /** Semitones above the root of the stacked tones, ascending, starting with 0. May exceed 11 above `seventh`. */
  intervals: number[];
  /** The named chord, or `null` when the stack matches no `ChordQualityId`. */
  chord: ChordSymbol | null;
  numeral: RomanNumeral;
}

/**
 * A Roman numeral for a chord in a key (`romanNumeral`).
 * @public
 */
export interface RomanNumeral {
  /** The full display text, for example `bVII`, `ii`, `vii°`, `III+`. */
  text: string;
  degree: ScaleDegreeNumber;
  /**
   * Accidental of the degree relative to the MAJOR scale on the key's tonic,
   * in every mode (the Roman-numeral convention, same as `PresetDegree`):
   * `romanNumeral(C major, Bb)` is bVII (TH-CH-6), and G in A minor is also
   * bVII.
   */
  accidental: -1 | 0 | 1;
  /** Upper case for chords with a major third, lower case for a minor third. */
  case: "upper" | "lower";
  /** Quality mark: `°` diminished, `+` augmented, empty otherwise. */
  mark: "" | "°" | "+";
}

// ---------------------------------------------------------------------------
// Harmony
// ---------------------------------------------------------------------------

/**
 * Evidence for `detectKey`: a chord list, or pitch classes with optional
 * weights (duration-weighted for imported timelines).
 * @public
 */
export type DetectKeyInput =
  | { kind: "chords"; chords: ChordSymbol[] }
  | {
      kind: "pitch-classes";
      pitchClasses: PitchClass[];
      /** Same length as `pitchClasses`; each defaults to 1. */
      weights?: number[];
    };

/**
 * One ranked key from `detectKey`. Only major and minor keys are considered.
 * @public
 */
export interface KeyCandidate {
  key: { tonic: NoteName; mode: MajorMinorMode };
  /** Higher is better. Comparable only within one call. */
  score: number;
}

/**
 * Failure codes of `detectKey` (empty evidence).
 * @public
 */
export type DetectKeyFailure = "no-candidates";

/**
 * What a `scalesForChord` candidate is: a mode or pentatonic on the chord's
 * root, or the chord's own arpeggio.
 * @public
 */
export type ChordScaleSource =
  | { kind: "mode"; scale: ScaleId }
  | { kind: "pentatonic"; scale: PentatonicFamilyScaleId }
  | { kind: "arpeggio"; quality: ChordQualityId };

/**
 * One ranked scale choice over a chord, tagged with its parent key.
 * @public
 */
export interface ScaleForChordCandidate {
  root: NoteName;
  source: ChordScaleSource;
  /** The key whose parent scale the candidate comes from. */
  parentKey: Key;
  /** True when the candidate contains every chord tone. */
  containsChordTones: boolean;
  /** Higher is better. Comparable only within one call. */
  score: number;
}

/**
 * A preset step: a degree plus an accidental relative to the MAJOR scale on
 * the key's tonic (the Roman-numeral convention), in every mode. `bVII` is
 * degree 7, accidental -1, so in A minor it is G (TH-HA-5: `i bVII bVI V` in
 * A minor gives Am G F E).
 * @public
 */
export interface PresetDegree {
  degree: ScaleDegreeNumber;
  /** Relative to the major scale on the tonic; absent means 0. */
  accidental?: -1 | 0 | 1;
}

/**
 * Failure codes of `resolvePreset`.
 * - `non-diatonic-degree`: a `'diatonic'` quality on a root outside the key's scale.
 * - `length-mismatch`: `qualities`, `minorQualities` or `bars` is not one per degree.
 * @public
 */
export type ResolvePresetFailure = "non-diatonic-degree" | "length-mismatch";

/**
 * A preset chord quality: a fixed quality, or `'diatonic'` to take the triad
 * the key's scale builds on that degree.
 * @public
 */
export type PresetQuality = ChordQualityId | "diatonic";

/**
 * A named progression in scale-degree terms (our own preset list). Resolved
 * against any key and mode by `resolvePreset`.
 * @public
 */
export interface ProgressionPreset {
  id: string;
  name: string;
  degrees: PresetDegree[];
  /** One per degree. Absent means `'diatonic'` for every step. */
  qualities?: PresetQuality[];
  /**
   * One per degree, used instead of `qualities` when the key's mode has a
   * minor third (so a 12-bar blues in a minor key uses i7 iv7 v7, TH-HA-7).
   */
  minorQualities?: PresetQuality[];
  /** Length of each step in bars, one per degree. Absent means one bar each. */
  bars?: number[];
}

/**
 * One row of `capoChart`: the shapes to play with the capo at `capo` so that
 * they sound as the original chords.
 * @public
 */
export interface CapoChartRow {
  /** Capo fret, 0 to 7. */
  capo: number;
  /** Shape names, one per input chord. */
  shapes: ChordSymbol[];
  /** How many of `shapes` are open-position chord shapes. */
  openCount: number;
  /** True when every shape is an open-position shape. */
  allOpen: boolean;
}

/**
 * A suggested next chord (`nextChordSuggestions`, v1.x).
 * @beta
 */
export interface ChordSuggestion {
  chord: ChordSymbol;
  numeral: RomanNumeral;
  /** Higher is better. */
  score: number;
}
