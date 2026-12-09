/**
 * The canonical Score model, validation and transforms (02 section 4.3,
 * 03 section 3).
 */

import type { Finger, FretNumber, Instrument, StringNumber } from "./fretboard";
import type { ChordSymbol, Key, MidiNote, Semitones } from "./theory";

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * Musical time in integer ticks at 960 per quarter note (alphaTab's
 * resolution). Seconds are always derived through the tempo map.
 * @public
 */
export type Tick = number;

/**
 * Ticks per quarter note, fixed for the whole engine.
 * @public
 */
export type Ppq = 960;

/**
 * Wall-clock or audio time in seconds.
 * @public
 */
export type Seconds = number;

/**
 * A time signature as `[beats per bar, beat unit]`, for example `[6, 8]`.
 * @public
 */
export type TimeSignature = [beats: number, unit: number];

/**
 * Formats a score can be read from. `pdf` is recognised but not importable
 * in v1.
 * @public
 */
export type ScoreFormat = "gp3" | "gp4" | "gp5" | "gpx" | "gp" | "musicxml" | "alphatex" | "pdf";

/**
 * Which engine generator produced a score.
 * @public
 */
export type GeneratorKind = "exercise" | "strum" | "backing" | "events";

/**
 * Where a score came from.
 * @public
 */
export type SourceInfo =
  | { kind: "file"; format: ScoreFormat; filename?: string }
  | { kind: "generated"; generator: GeneratorKind };

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

/**
 * The canonical imported or generated piece.
 * @public
 */
export interface Score {
  title: string;
  artist?: string;
  tracks: Track[];
  /** Per-bar data shared by every track; `masterBars[i]` goes with `track.bars[i]`. */
  masterBars: MasterBar[];
  source: SourceInfo;
}

/**
 * One track (one stave of one instrument).
 * @public
 */
export interface Track {
  /** Unique within the score, stable across re-imports of the same file. */
  id: string;
  name: string;
  instrument: Instrument;
  /** One per master bar. */
  bars: Bar[];
  isPercussion: boolean;
}

/**
 * A tempo change inside a bar.
 * @public
 */
export interface TempoChange {
  /** Ticks from the start of the bar. */
  tick: Tick;
  /** Quarter notes per minute. */
  bpm: number;
}

/**
 * A repeat sign or navigation marker that a bar carries.
 * @public
 */
export type RepeatMarker = "segno" | "segno-segno" | "coda" | "double-coda" | "fine";

/**
 * A jump instruction at the end of a bar.
 * @public
 */
export type RepeatJump =
  | "da-capo"
  | "da-capo-al-fine"
  | "da-capo-al-coda"
  | "da-capo-al-double-coda"
  | "dal-segno"
  | "dal-segno-al-fine"
  | "dal-segno-al-coda"
  | "dal-segno-al-double-coda"
  | "dal-segno-segno"
  | "dal-segno-segno-al-fine"
  | "dal-segno-segno-al-coda"
  | "dal-segno-segno-al-double-coda"
  | "to-coda"
  | "to-double-coda";

/**
 * Repeat structure of a bar. `unroll` expands it into playback order.
 * @public
 */
export interface RepeatInfo {
  /** A repeat starts at this bar. */
  open?: boolean;
  /** A repeat ends at this bar; the value is the total number of plays (2 = play twice). */
  close?: number;
  /** Alternate endings (1-based passes) this bar belongs to, for example `[1]` or `[2, 3]`. */
  endings?: number[];
  marker?: RepeatMarker;
  jump?: RepeatJump;
}

/**
 * A swing or triplet feel flag, applied when compiling ticks.
 * @public
 */
export type Feel =
  | "triplet-8th"
  | "triplet-16th"
  | "dotted-8th"
  | "dotted-16th"
  | "scottish-8th"
  | "scottish-16th";

/**
 * Per-bar data shared by all tracks.
 * @public
 */
export interface MasterBar {
  timeSig: TimeSignature;
  /** Empty when the tempo carries over from the previous bar. Bar 0 has at least one. */
  tempoChanges: TempoChange[];
  repeat?: RepeatInfo;
  /** Section name, for example "Chorus". */
  section?: string;
  /** Key signature from this bar on, when the file sets one. */
  key?: Key;
  /** Absent means straight. */
  tripletFeel?: Feel;
}

/**
 * One bar of one track.
 * @public
 */
export interface Bar {
  /** Each voice is a list of beats in time order. */
  voices: Beat[][];
}

/**
 * A strum marking on a beat.
 * @public
 */
export interface BeatStrum {
  dir: "down" | "up";
  /** Total time across the strum in ticks as written; 0 means the player's default spread. */
  spread: Tick;
}

/**
 * One rhythmic position in a voice.
 * @public
 */
export interface Beat {
  /** Ticks from the start of the bar (source bar, before unrolling). */
  tick: Tick;
  duration: Tick;
  notes: Note[];
  rest: boolean;
  grace?: "before" | "on";
  strum?: BeatStrum;
  pick?: "down" | "up";
  chord?: ChordSymbol;
  text?: string;
}

/**
 * Identifies a note in a score: source bar, voice, beat index and string.
 * Unique because one string sounds at most one note per beat.
 * @public
 */
export interface NoteRef {
  /** Source bar index, 0-based. */
  bar: number;
  /** Voice index within the bar. */
  voice: number;
  /** Beat index within the voice. */
  beat: number;
  string: StringNumber;
}

/**
 * Kind of a harmonic.
 * @public
 */
export type HarmonicKind = "natural" | "artificial" | "pinch" | "tap";

/**
 * A harmonic marking.
 * @public
 */
export interface Harmonic {
  kind: HarmonicKind;
  /** The harmonic's touch point as a fret value (12 for the octave harmonic; may be fractional). */
  value: number;
}

/**
 * Accent strength: 0 none, 1 accent, 2 heavy accent.
 * @public
 */
export type Accent = 0 | 1 | 2;

/**
 * One note.
 * @public
 */
export interface Note {
  string: StringNumber;
  fret: FretNumber;
  /**
   * Sounding pitch. Validation checks that it equals
   * `tuning[string - 1] + capo + fret` (SC-1).
   */
  midi: MidiNote;
  /** Fretting finger when the file supplies one. */
  finger?: Finger;
  /** Set on a tie destination: the note this one continues. Same string and fret. */
  tieFrom?: NoteRef;
  /** Link from this note into the next note on the same string. */
  link?: "hammer" | "pull" | "slideLegato" | "slideShift";
  slideIn?: "below" | "above";
  slideOut?: "up" | "down";
  bend?: Bend;
  vibrato?: VibratoDepth;
  palmMute: boolean;
  letRing: boolean;
  dead: boolean;
  ghost: boolean;
  staccato: boolean;
  accent: Accent;
  harmonic?: Harmonic;
  tap: boolean;
}

/**
 * Vibrato width.
 * @public
 */
export type VibratoDepth = "slight" | "wide";

/**
 * Shape of a bend, derived from its points (start, peak, end), never copied
 * from the file's bend type.
 * @public
 */
export type BendKind =
  | "bend"
  | "release"
  | "bendRelease"
  | "hold"
  | "prebend"
  | "prebendBend"
  | "prebendRelease"
  | "custom";

/**
 * One bend point.
 * @public
 */
export interface BendPoint {
  /** Position across the note, 0 to 1. */
  at: number;
  /** Pitch offset in semitones (full bend 2.0). */
  semitones: Semitones;
}

/**
 * A bend: kind plus a piecewise-linear curve across the note.
 * @public
 */
export interface Bend {
  kind: BendKind;
  points: BendPoint[];
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Severity of a validation or import issue.
 * @public
 */
export type IssueSeverity = "info" | "warn" | "error";

/**
 * Codes `validate` reports (02 section 4.3 rules).
 * @public
 */
export type ValidationCode =
  | "pitch-mismatch"
  | "overlapping-notes"
  | "bar-underfilled"
  | "bar-overfilled"
  | "tie-mismatch"
  | "string-out-of-range"
  | "fret-out-of-range";

/**
 * Where in a score an issue is.
 * @public
 */
export interface ScoreLocation {
  track: string;
  /** Source bar index, 0-based. */
  bar: number;
  voice?: number;
  beat?: number;
  string?: StringNumber;
}

/**
 * One problem found by `validate`.
 * @public
 */
export interface ValidationIssue {
  severity: IssueSeverity;
  code: ValidationCode;
  where: ScoreLocation;
  message: string;
}

// ---------------------------------------------------------------------------
// Transforms
// ---------------------------------------------------------------------------

/**
 * One bar in playback order after `unroll`.
 * @public
 */
export interface UnrolledBar {
  /** Position in playback order, 0-based. */
  index: number;
  /** The master bar it plays, 0-based. */
  sourceBar: number;
  /** Which time through a repeat this is, 1-based. */
  pass: number;
  /** Absolute tick of the bar start in playback order. */
  startTick: Tick;
  endTick: Tick;
}

/**
 * Result of `unroll`: playback order and the mapping both ways.
 * @public
 */
export interface UnrollResult {
  bars: UnrolledBar[];
  /** For each source bar, the unrolled indices that play it, in order. */
  sourceToUnrolled: number[][];
  /** End tick of the last unrolled bar. */
  endTick: Tick;
}

/**
 * Failure codes of `unroll`: a jump with no target, or a structure that
 * would unroll past a sanity cap.
 * @public
 */
export type UnrollFailure = "invalid-repeat-structure" | "unroll-too-long";

/**
 * How `transpose` treats frets.
 * - `same-shape`: every fret moves by the interval; fails if a fret leaves 0 to 24.
 * - `same-position`: reassigns strings to stay in the original hand position.
 * @public
 */
export type Refret = "same-shape" | "same-position";

/**
 * Options for `transpose`.
 * @public
 */
export interface TransposeOptions {
  refret: Refret;
}

/**
 * Failure codes of `transpose` (SC-6).
 * @public
 */
export type TransposeFailure = "fret-out-of-range" | "no-string-assignment";

/**
 * Failure codes of `sliceBars`.
 * @public
 */
export type SliceFailure = "bar-out-of-range";

/**
 * A beat placed at an absolute tick, the input to `scoreFromEvents`.
 * `scoreFromEvents` splits events into bars (tying across bar lines) and
 * fills gaps with rests.
 * @public
 */
export interface ScoreEvent extends Omit<Beat, "tick" | "rest"> {
  /** Absolute tick from the start of the piece. */
  tick: Tick;
}

/**
 * Metadata for `scoreFromEvents`.
 * @public
 */
export interface ScoreFromEventsMeta {
  title: string;
  instrument: Instrument;
  timeSig: TimeSignature;
  /** Quarter notes per minute. */
  bpm: number;
  generator: GeneratorKind;
  key?: Key;
  /** Number of bars; default enough to hold every event. */
  bars?: number;
  trackName?: string;
}

/**
 * Failure codes of `scoreFromEvents`.
 * @public
 */
export type ScoreFromEventsFailure = "events-overlap" | "fret-out-of-range" | "invalid-meta";
