/**
 * Fretboard types: instrument, positions, voicings, triads, arpeggios and
 * voice leading (03 sections 2.1 to 2.5, 02 section 4.2).
 */

import type { Result } from "./result";
import type {
  ChordQualityId,
  ChordSymbol,
  ChordToneRole,
  DegreeLabel,
  MidiNote,
  NoteName,
  PitchClass,
} from "./theory";

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * A string number. 1 is the highest-pitched string, as guitarists say it
 * (02 section 4.1). alphaTab numbers from the lowest; the importer converts.
 * @public
 */
export type StringNumber = number;

/**
 * A fret number, integer 0 to 24, relative to the capo when one is set
 * (`fret 0` is the capo).
 * @public
 */
export type FretNumber = number;

/**
 * A fretting-hand finger: 1 index, 2 middle, 3 ring, 4 pinky. 0 means no
 * fretting finger (an open string). Thumb fretting is not modelled in v1.
 * alphaTab numbers its thumb 0, so the importer maps alphaTab `Thumb` (0),
 * `Unknown` and `NoOrDead` to an absent finger, never to 0.
 * @public
 */
export type Finger = 0 | 1 | 2 | 3 | 4;

/**
 * A CAGED shape letter.
 * @public
 */
export type CagedShape = "C" | "A" | "G" | "E" | "D";

// ---------------------------------------------------------------------------
// Instrument
// ---------------------------------------------------------------------------

/**
 * A stringed instrument. `tuning` is MIDI numbers from string 1 to string N,
 * any N from 4 to 8; the string count is `tuning.length`.
 * @public
 */
export interface Instrument {
  tuning: MidiNote[];
  /** Capo fret, 0 for none. Frets in every other type are relative to it. */
  capo: number;
  /** Number of frets above the capo that exist on the neck (at most 24). */
  frets: number;
}

/**
 * Identifier of a bundled tuning preset (`TUNINGS` is runtime data in
 * `fretboard`).
 * @public
 */
export type TuningId =
  | "standard"
  | "half-step-down"
  | "whole-step-down"
  | "drop-d"
  | "drop-c"
  | "dadgad"
  | "open-g"
  | "open-d"
  | "open-e"
  | "open-a"
  | "open-c"
  | "seven-string-standard"
  | "eight-string-standard"
  | "bass-four-standard"
  | "bass-five-standard";

/**
 * A tuning preset.
 * @public
 */
export interface TuningPreset {
  id: TuningId;
  name: string;
  /** MIDI numbers from string 1 to string N. */
  tuning: MidiNote[];
}

/**
 * Failure codes of `makeInstrument`.
 * @public
 */
export type InstrumentFailure =
  | "string-count-out-of-range"
  | "capo-out-of-range"
  | "fret-count-out-of-range"
  | "invalid-tuning";

/**
 * Failure codes of `noteAt` and `fretsFor` ("note not on this string").
 * @public
 */
export type NeckLookupFailure = "string-out-of-range" | "fret-out-of-range";

/**
 * A position on the neck.
 * @public
 */
export interface Fretted {
  string: StringNumber;
  fret: FretNumber;
}

/**
 * A fretted note with its pitch, as returned by `noteMap`.
 * @public
 */
export interface NeckNote extends Fretted {
  midi: MidiNote;
  pc: PitchClass;
}

/**
 * Options for `noteMap`: the fret range to map, inclusive (NK-IN-3 maps
 * frets 5 to 8).
 * @public
 */
export interface NoteMapOptions {
  /** Lowest fret (default 0). */
  loFret?: FretNumber;
  /** Highest fret (default the instrument's `frets`). */
  hiFret?: FretNumber;
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

/**
 * A scale position system.
 * @public
 */
export type PositionSystem = "caged" | "3nps" | "box" | "diagonal" | "blues";

/**
 * A scale position: one playable pattern of a scale on the neck.
 * @public
 */
export interface Position {
  system: PositionSystem;
  /**
   * Stable within a system: `box-1` to `box-5`, `3nps-1` to `3nps-7`,
   * `diagonal-1` and `diagonal-2`, `blues-1` to `blues-4` and `blues-all`, and
   * the shape letter (`C`, `A`, `G`, `E`, `D`) for CAGED.
   */
  id: string;
  /** Display label, for example "Box 1" or "E shape"; CAGED is never labelled by number. */
  label: string;
  loFret: FretNumber;
  hiFret: FretNumber;
  /** Every note of the position, ordered by string (highest number first) then fret. */
  notes: Fretted[];
  /**
   * CAGED shape letter of the open-chord form this position grows from, set
   * by `positions()` for CAGED positions and pentatonic boxes, computed from
   * the instrument and tonic (so a 7-string box is labelled correctly).
   * Absent for 3NPS, diagonals and blues boxes.
   */
  shape?: CagedShape;
  /**
   * The pieces a position is made of, in the order they are played: the
   * repeating blocks of a pentatonic diagonal, or the boxes of `blues-all`.
   * Each is outlined by itself. Together they hold `notes`; a note of two
   * pieces is in both. Absent for a position that is one piece.
   */
  parts?: Fretted[][];
  /**
   * Blues boxes: notes beside the box that are borrowed for color, in passing
   * or by a bend. They are not in `notes`.
   */
  color?: Fretted[];
}

/**
 * Failure codes of `positions` (for example pentatonic boxes asked of a
 * scale that is not pentatonic, or 3NPS of a scale that is not seven-note).
 * @public
 */
export type PositionsFailure = "unsupported-scale";

/**
 * Options for `positionContaining`.
 * @public
 */
export interface PositionContainingOptions {
  /** Id of the position already in use; it wins ties. */
  preferId?: string;
}

/**
 * Result of `positionContaining`.
 * @public
 */
export interface PositionMatch {
  /** Index into the positions passed in. */
  index: number;
  position: Position;
  /** How many of the given notes the position covers. */
  covered: number;
}

/**
 * Failure codes of `positionContaining` (empty position list).
 * @public
 */
export type PositionContainingFailure = "no-candidates";

/**
 * A vertex of an outline polygon in neck cell coordinates. `x` is a fret-wire
 * coordinate: the cell of fret `f` spans `x` from `f - 1` to `f` (an open
 * string's cell spans -1 to 0). `y` is a string-row coordinate: the row of
 * string `s` spans `y` from `s - 1` to `s`.
 * @public
 */
export interface OutlineVertex {
  x: number;
  y: number;
}

/**
 * A closed rectilinear polygon. Vertices are in order; the last connects back
 * to the first, which is not repeated.
 * @public
 */
export interface OutlinePolygon {
  vertices: OutlineVertex[];
}

/**
 * Result of `outline`: the cells a position occupies merged into rectilinear
 * polygons, so a renderer can draw a shape outline without geometry code. A
 * contiguous position yields one polygon with no holes.
 * @public
 */
export interface Outline {
  cells: Fretted[];
  polygons: OutlinePolygon[];
}

// ---------------------------------------------------------------------------
// Voicings
// ---------------------------------------------------------------------------

/**
 * Role of one sounded string in a voicing: a chord-tone role, or a doubling
 * of a tone already sounded lower.
 * @public
 */
export type ToneRole = ChordToneRole | "doubling";

/**
 * A barre: one finger across adjacent strings at one fret.
 * @public
 */
export interface Barre {
  fret: FretNumber;
  /** Lowest-numbered (highest-pitched) string covered. */
  fromString: StringNumber;
  /** Highest-numbered (lowest-pitched) string covered. */
  toString: StringNumber;
  finger: 1 | 2 | 3 | 4;
}

/**
 * Where a voicing came from.
 * @public
 */
export type VoicingSource = "authored" | "caged" | "generated";

/**
 * A chord voicing. Every per-string array is indexed by string number minus
 * one (index 0 is string 1), like `Instrument.tuning`. So the C chord written
 * `x32010` (low string first) is `frets: [0, 1, 0, 2, 3, null]`.
 * @public
 */
export interface Voicing {
  /** Fret per string, `null` for a muted string. */
  frets: (FretNumber | null)[];
  /** Finger per string, `null` for a muted string, 0 for an open string. */
  fingers: (Finger | null)[];
  barres: Barre[];
  /** Lowest fret a chord diagram starts at (1 for open shapes). */
  baseFret: FretNumber;
  /** Role per string, `null` for a muted string. */
  toneRoles: (ToneRole | null)[];
  /** Chord intervals (semitones above the root) that are not sounded. */
  omitted: number[];
  source: VoicingSource;
  /** Rank score from the finder; lower is easier. */
  difficulty: number;
}

/**
 * Options for `voicings`. The time budget needs a clock; engine purity means
 * it is passed in.
 * @public
 */
export interface VoicingOptions {
  /** Maximum voicings returned (default 6). */
  maxResults?: number;
  /** Candidate budget for the finder (default 1,000). */
  maxCandidates?: number;
  /** Time budget for the finder in milliseconds (default 20); needs `clock`. */
  budgetMs?: number;
  /** Monotonic clock in milliseconds. Without it only `maxCandidates` limits the search. */
  clock?: () => number;
}

/**
 * Failure codes of `voicings` (NK-VO-7).
 * @public
 */
export type VoicingFailure = "too-many-tones" | "no-candidates";

/**
 * A chord tone that a voicing leaves out.
 * @public
 */
export interface OmittedTone {
  /** Semitones above the root. */
  interval: number;
  role: ChordToneRole;
}

/**
 * Result of `describeVoicing`.
 * @public
 */
export interface VoicingDescription {
  /** Role per string (index 0 is string 1), `null` for a muted string. */
  roles: (ToneRole | null)[];
  omitted: OmittedTone[];
}

// ---------------------------------------------------------------------------
// Triads and arpeggios
// ---------------------------------------------------------------------------

/**
 * Qualities `triadVoicings` accepts: the three-tone qualities.
 * @public
 */
export type TriadQualityId = Extract<ChordQualityId, "maj" | "m" | "dim" | "aug" | "sus2" | "sus4">;

/**
 * Triad inversion: 0 root position, 1 first inversion, 2 second inversion.
 * @public
 */
export type TriadInversion = 0 | 1 | 2;

/**
 * Three adjacent strings, lowest-pitched first (string 3, 2, 1 is
 * `[3, 2, 1]`).
 * @public
 */
export type StringSet = [StringNumber, StringNumber, StringNumber];

/**
 * One note of a triad grip.
 * @public
 */
export interface TriadNote extends Fretted {
  midi: MidiNote;
  role: ChordToneRole;
}

/**
 * A three-note grip on three adjacent strings.
 * @public
 */
export interface TriadVoicing {
  root: NoteName;
  quality: TriadQualityId;
  stringSet: StringSet;
  inversion: TriadInversion;
  /** Low to high in pitch, one per string of `stringSet`. */
  notes: [TriadNote, TriadNote, TriadNote];
}

/**
 * Options for `triadPath`.
 * @public
 */
export interface TriadPathOptions {
  /** Instrument to find grips on (default standard six-string tuning, no capo, 24 frets). */
  instrument?: Instrument;
  /** String sets to choose from (default all adjacent sets). */
  stringSets?: StringSet[];
  /** Highest fret to use (default 15). */
  maxFret?: FretNumber;
  /** Grip to start from; otherwise the first chord's lowest grip. */
  start?: TriadVoicing;
}

/**
 * Failure codes of the triad functions. `unsupported-quality` is returned for
 * chords that are not three-tone qualities.
 * @public
 */
export type TriadFailure = "no-candidates" | "unsupported-quality";

/**
 * Failure codes of `cagedShapeForTriad`.
 * @public
 */
export type CagedShapeFailure = "no-candidates";

/**
 * The nine arpeggio qualities with generated shapes (NK-AR-3).
 * @public
 */
export type ArpeggioQualityId = Extract<
  ChordQualityId,
  "maj" | "m" | "maj7" | "m7" | "7" | "dim" | "aug" | "m7b5" | "dim7"
>;

/**
 * One note of an arpeggio shape.
 * @public
 */
export interface ArpeggioNote extends Fretted {
  /** Degree relative to the chord root, for example `1`, `b3`, `b7`. */
  degree: DegreeLabel;
  finger: Finger;
}

/**
 * A generated arpeggio shape inside one CAGED window of the root.
 * @public
 */
export interface ArpeggioShape {
  form: CagedShape;
  root: NoteName;
  quality: ArpeggioQualityId;
  /** Ordered by pitch, low to high; at most two per string. */
  notes: ArpeggioNote[];
}

/**
 * Failure codes of `arpeggioShapes`.
 * @public
 */
export type ArpeggioFailure = "unsupported-quality";

// ---------------------------------------------------------------------------
// Voice leading
// ---------------------------------------------------------------------------

/**
 * Pins chord `chord`'s slot to candidate `candidate`.
 * @public
 */
export interface VoicingLock {
  /** Index into the chord list. */
  chord: number;
  /** Index into that chord's candidate list. */
  candidate: number;
}

/**
 * Replaces chord `chord`'s candidates with one user-chosen voicing.
 * @public
 */
export interface VoicingOverride {
  chord: number;
  voicing: Voicing;
}

/**
 * Options for `selectVoicings`.
 * @public
 */
export interface VoiceLeadingOptions {
  locks?: VoicingLock[];
  overrides?: VoicingOverride[];
  /** Add the cost of returning from the last chord to the first. */
  loop?: boolean;
}

/**
 * Result of `selectVoicings`.
 * @public
 */
export interface VoiceLeadingResult {
  /** Chosen candidate index per chord (an overridden slot reports 0). */
  picks: number[];
  /** Chosen voicing per chord. */
  voicings: Voicing[];
  /** Total path cost. */
  cost: number;
  /** Move cost into each chord from the previous one; entry 0 is the loop-back move when `loop` is set, else 0. */
  moves: number[];
}

/**
 * Failure codes of `selectVoicings`. For `no-candidates` and `invalid-lock`
 * the failure's `detail` is always set and names the chord and its index as
 * a {@link VoiceLeadingFailureDetail} (NK-VL-4); for `length-mismatch` it is
 * absent.
 * @public
 */
export type VoiceLeadingFailure = "no-candidates" | "invalid-lock" | "length-mismatch";

/**
 * The chord a voice-leading failure is about.
 * @public
 */
export interface VoiceLeadingFailureDetail {
  /** Index into the chord list of the chord that failed. */
  chordIndex: number;
  chord: ChordSymbol;
}

/**
 * Return type of `selectVoicings`.
 * @public
 */
export type VoiceLeadingOutcome = Result<VoiceLeadingResult, VoiceLeadingFailure, VoiceLeadingFailureDetail>;
