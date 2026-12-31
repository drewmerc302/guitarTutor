/**
 * Generator types: metronome, exercises and pick sequencer, strumming,
 * backing (03 section 7).
 */

import type { Instrument, Voicing } from "./fretboard";
import type { Lens } from "./lens";
import type { Ppq, Seconds, Tick, TimeSignature } from "./score";
import type { ChordSymbol, Key, MidiNote } from "./theory";
import type { StrumDirection } from "./timeline";

// ---------------------------------------------------------------------------
// Metronome
// ---------------------------------------------------------------------------

/**
 * Loudness of one click.
 * @public
 */
export type ClickLevel = "accent" | "normal" | "soft" | "silent";

/**
 * The note value one metronome beat lasts. A 6/8 bar counted in two is
 * `dotted-quarter` with subdivision 3.
 * @public
 */
export type BeatUnit =
  | "half"
  | "quarter"
  | "eighth"
  | "sixteenth"
  | "dotted-half"
  | "dotted-quarter"
  | "dotted-eighth";

/**
 * Clicks per beat.
 * @public
 */
export type Subdivision = 1 | 2 | 3 | 4 | 5 | 6 | 8;

/**
 * Speed trainer: raise the tempo by `step` bpm every `everyBars` bars until
 * `target`, then hold.
 * @public
 */
export interface SpeedTrainer {
  step: number;
  everyBars: number;
  target: number;
}

/**
 * Silent-bar training: `play` audible bars then `mute` silent bars, repeating.
 * Silent clicks are still emitted with `audible: false` so the display runs.
 * @public
 */
export interface SilentBars {
  play: number;
  mute: number;
}

/**
 * A resolved, clamped metronome configuration.
 * @public
 */
export interface MetronomeConfig {
  /** Beats per minute in `beatUnit`, 20 to 400. */
  bpm: number;
  /** 1 to 16. */
  beatsPerBar: number;
  beatUnit: BeatUnit;
  subdivision: Subdivision;
  /** Swing as a percentage 50 to 75 (50 is straight); only applies with subdivision 2. */
  swing: number;
  /** One level per click of a bar: length `beatsPerBar * subdivision`. */
  levels: ClickLevel[];
  countInBars: number;
  trainer?: SpeedTrainer;
  silentBars?: SilentBars;
  /** Stop after this many seconds. */
  timerSeconds?: number;
}

/**
 * Unclamped user input to `resolveMetronome`; every field is optional and
 * every value is clamped or defaulted.
 * @public
 */
export type MetronomeInput = Partial<MetronomeConfig>;

/**
 * One metronome click.
 * @public
 */
export interface Click {
  /** Seconds from the start of bar 1 (count-in clicks are negative). */
  time: Seconds;
  /** 1-based bar number; count-in bars are 0 and below. */
  bar: number;
  /** 1-based beat in the bar. */
  beat: number;
  /** 0-based subdivision within the beat. */
  sub: number;
  level: ClickLevel;
  /** False during silent bars or for `silent` level. */
  audible: boolean;
}

/**
 * Failure codes of `tempoFromTaps`.
 * @public
 */
export type TapTempoFailure = "not-enough-taps";

// ---------------------------------------------------------------------------
// Exercises
// ---------------------------------------------------------------------------

/**
 * Note order patterns of an exercise.
 * @public
 */
export type ExercisePattern =
  | "straight"
  | "double-pick"
  | "groups-of-3"
  | "groups-of-4"
  | "groups-of-5"
  | "groups-of-6"
  | "thirds"
  | "fourths"
  | "diatonic-triads"
  | "string-skip"
  | "one-per-string"
  | "spider";

/**
 * Rhythm of an exercise.
 * @public
 */
export type ExerciseRhythm = "eighths" | "triplets" | "sixteenths" | "quintuplets" | "sextuplets" | "quarters";

/**
 * Direction of an exercise; `up-down` does not repeat the top note.
 * @public
 */
export type ExerciseDirection = "up" | "down" | "up-down";

/**
 * Which notes get accents.
 * @public
 */
export type AccentRule =
  | "beat"
  | "group-start"
  | "string-change"
  | "backbeat"
  | "chord-tones"
  | "none";

/**
 * Picking style: alternate (default), or economy on string changes for
 * one-note-per-string patterns.
 * @public
 */
export type PickingStyle = "alternate" | "economy";

/**
 * A pick stroke.
 * @public
 */
export type PickStroke = "down" | "up";

/**
 * Input to `exercise`: a lens (a scale or arpeggio in a position) plus how to
 * play through it. The sequence ends on the root, held to the end of the bar.
 * @public
 */
export interface ExerciseInput {
  lens: Lens;
  instrument: Instrument;
  pattern: ExercisePattern;
  rhythm: ExerciseRhythm;
  direction: ExerciseDirection;
  accent: AccentRule;
  picking: PickingStyle;
  /** Mark ascending same-string pairs as hammer-ons and descending as pull-offs. */
  legato: boolean;
  /** Play the move up or down a string that is longer than a hand as a slide. Default `false`. */
  slides?: boolean;
  /** Leave out the notes under the lowest root of the lens and over its highest. Default `false`. */
  rootToRoot?: boolean;
  /** Quarter notes per minute. */
  bpm: number;
  /** Default `[4, 4]`. */
  timeSig?: TimeSignature;
}

/**
 * Failure codes of `exercise`.
 * @public
 */
export type ExerciseFailure = "empty-lens" | "unsupported-pattern";

/**
 * Options for `pickSequence`.
 * @public
 */
export interface PickSequenceOptions {
  picking: PickingStyle;
  /** Stroke of the first note (default down). */
  start?: PickStroke;
  /** Note indices that fall on a beat; strokes reset there when the style needs it. */
  beatStarts?: number[];
}

// ---------------------------------------------------------------------------
// Strumming
// ---------------------------------------------------------------------------

/**
 * One slot character of a strum pattern.
 * - `D`, `U`: strum down, up.
 * - `d`, `u`: light strum.
 * - `x`: left-hand mute (chuck), direction from the pendulum.
 * - `p`: palm-muted strum.
 * - `b`: bass string only.
 * - `s`: staccato strum.
 * - `.`: no contact (the hand still swings).
 * @public
 */
export type StrumChar = "D" | "U" | "d" | "u" | "x" | "p" | "b" | "s" | ".";

/**
 * How triplet patterns map onto the pendulum: `alternate` keeps swinging
 * down-up across beats; `reset` starts every beat with a down swing.
 * @public
 */
export type TripletHand = "alternate" | "reset";

/**
 * A strumming pattern.
 * @public
 */
export interface StrumPattern {
  meter: TimeSignature;
  /**
   * Slots per beat. In compound meters (numerator divisible by 3 and above 3,
   * unit 8) a beat is a dotted quarter, so beats per bar = numerator / 3: 6/8
   * with 3 slots per beat has six slots per bar (ST-8).
   */
  slotsPerBeat: 2 | 3 | 4;
  /** Swing as a percentage 50 to 75 (50 is straight, 66.7 is triplet swing). */
  swing: number;
  /** One string per bar, one `StrumChar` per slot. */
  bars: string[];
  /** Accented slot indices, counted across all bars. */
  accents?: number[];
  tripletHand: TripletHand;
}

/**
 * Options for `parsePattern`: what the text alone cannot say. The slot count
 * checked by `wrong-slot-count` comes from `meter` and `slotsPerBeat`.
 * @public
 */
export interface ParsePatternOptions {
  meter: TimeSignature;
  /** Slots per beat; in compound meters a beat is a dotted quarter (see `StrumPattern.slotsPerBeat`). */
  slotsPerBeat: 2 | 3 | 4;
  /** Swing percentage 50 to 75 (default 50, straight). */
  swing?: number;
  /** How triplet slots map onto the pendulum, see {@link TripletHand}. */
  tripletHand?: TripletHand;
}

/**
 * Failure codes of `parsePattern`.
 * @public
 */
export type StrumParseFailure = "empty-pattern" | "unknown-symbol" | "wrong-slot-count";

/**
 * What a slot does to the strings.
 * @public
 */
export type StrumStrike = "full" | "light" | "chuck" | "palm" | "bass" | "staccato" | "none";

/**
 * The hand in one slot: the pendulum direction and whether it touches the
 * strings.
 * @public
 */
export interface HandSlot {
  /** 0-based slot index across all bars. */
  index: number;
  /** 0-based bar index. */
  bar: number;
  dir: StrumDirection;
  contact: boolean;
  symbol: StrumChar;
  strike: StrumStrike;
  accent: boolean;
}

/**
 * A pattern warning (not an error).
 * @public
 */
export interface StrumWarning {
  code: "direction-contradicts-pendulum";
  /** 0-based slot index across all bars. */
  slot: number;
  message: string;
}

/**
 * Result of `hand`.
 * @public
 */
export interface HandResult {
  slots: HandSlot[];
  warnings: StrumWarning[];
}

/**
 * Options for `strumScore`.
 * @public
 */
export interface StrumScoreOptions {
  instrument: Instrument;
  /** Quarter notes per minute. */
  bpm: number;
  /** Bars to generate. */
  bars: number;
  chord?: ChordSymbol;
}

/**
 * One chord of `strumChanges`: how it is held, and for how long.
 * @public
 */
export interface StrumChange {
  voicing: Voicing;
  chord?: ChordSymbol;
  /** Whole ticks at 960 to the quarter note, more than 0. It need not be a whole bar. */
  ticks: number;
}

/**
 * Options for `strumChanges`.
 * @public
 */
export interface StrumChangesOptions {
  instrument: Instrument;
  /** Quarter notes per minute. */
  bpm: number;
  /** Silence before the first chord, in ticks, so that it can begin inside a bar. */
  lead?: number;
}

/**
 * Failure codes of `strumScore`.
 * @public
 */
export type StrumScoreFailure = "empty-voicing" | "invalid-pattern";

// ---------------------------------------------------------------------------
// Backing
// ---------------------------------------------------------------------------

/**
 * Drum hit strength per grid slot: 0 none, 1 hit, 2 accent.
 * @public
 */
export type DrumStep = 0 | 1 | 2;

/**
 * A drum piece the backing uses.
 * @public
 */
export type DrumPiece = "kick" | "snare" | "hat";

/**
 * A groove: kick, snare and hat grids for one bar of a meter.
 * @public
 */
export interface Groove {
  id: string;
  name: string;
  meter: TimeSignature;
  /**
   * Slots per beat. In compound meters (numerator divisible by 3 and above 3,
   * unit 8) a beat is a dotted quarter: beats per bar = numerator / 3.
   */
  slotsPerBeat: 2 | 3 | 4;
  /** Swing percentage 50 to 75; ignored for 6/8 (BK-5). */
  swing: number;
  /** One step per slot of the bar. */
  kick: DrumStep[];
  snare: DrumStep[];
  hat: DrumStep[];
}

/**
 * A chord in a progression with its length.
 * @public
 */
export interface ProgressionChord {
  chord: ChordSymbol;
  /** Length in beats of the meter (half a 4/4 bar is 2). */
  beats: number;
}

/**
 * A chord progression to play over.
 * @public
 */
export interface Progression {
  key?: Key;
  meter: TimeSignature;
  chords: ProgressionChord[];
}

/**
 * Options for `backing`.
 * @public
 */
export interface BackingOptions {
  /** Comping pattern. */
  strum: StrumPattern;
  /** One voicing per progression chord (from `selectVoicings`). */
  voicings: Voicing[];
  instrument: Instrument;
  /** Seed for any variation; same inputs and seed give the same plan. */
  seed: number;
  /** Times to play the progression (default 1). */
  passes?: number;
  /**
   * Play the drums and the bass as a band would: hits of different strength,
   * ghost notes and fills, fifths and steps in the bass, and the small
   * unevenness of a hand, which `seed` sets. `firstBar` is the bar of the
   * progression the plan starts with (0 is its first), so that a fill comes at
   * its end wherever it is entered. Left out, the groove is played as written.
   */
  played?: { firstBar: number };
}

/**
 * One drum hit of a backing plan.
 * @public
 */
export interface DrumHit {
  tick: Tick;
  piece: DrumPiece;
  /** 0 to 1. */
  velocity: number;
  /** General MIDI key of a hit on another piece of the kit (a tom, the crash, the open hat); `piece` is then the nearest of the three. */
  key?: MidiNote;
}

/**
 * One comping strum of a backing plan.
 * @public
 */
export interface CompingStrum {
  tick: Tick;
  duration: Tick;
  dir: StrumDirection;
  strike: StrumStrike;
  /** Pitches in strum order. */
  midi: MidiNote[];
  /** 0 to 1. */
  velocity: number;
}

/**
 * One bass note of a backing plan.
 * @public
 */
export interface BassNote {
  tick: Tick;
  duration: Tick;
  midi: MidiNote;
  /** 0 to 1. */
  velocity: number;
}

/**
 * A backing plan in ticks; `audioplan` turns it into timed audio events.
 * @public
 */
export interface BackingPlan {
  ppq: Ppq;
  meter: TimeSignature;
  /** Total bars covered. */
  bars: number;
  drums: DrumHit[];
  comping: CompingStrum[];
  bass: BassNote[];
}

/**
 * Failure codes of `backing`.
 * @public
 */
export type BackingFailure = "empty-progression" | "voicing-count-mismatch" | "meter-mismatch";
