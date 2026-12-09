/**
 * Timeline types: the score unrolled and flattened for one track
 * (02 section 4.4, 03 sections 5.1 and 5.3).
 */

import type { Finger, FretNumber, Instrument, StringNumber } from "./fretboard";
import type { Confidence } from "./import";
import type {
  Accent,
  Harmonic,
  Ppq,
  Seconds,
  Tick,
  TimeSignature,
  UnrollFailure,
  VibratoDepth,
} from "./score";
import type { ChordSymbol, Key, MidiNote, Semitones } from "./theory";

/**
 * One point of a tempo map.
 * @public
 */
export interface TempoPoint {
  /** Unrolled tick where this tempo starts. */
  tick: Tick;
  /** Quarter notes per minute. */
  bpm: number;
  /** Seconds at `tick` (at speed 1). */
  seconds: Seconds;
}

/**
 * Tick to seconds mapping, piecewise linear and continuous. `points` is
 * sorted by tick and starts at tick 0.
 * @public
 */
export interface TempoMap {
  points: TempoPoint[];
}

/**
 * One unrolled bar of a timeline.
 * @public
 */
export interface BarSpan {
  /** Position in playback order, 0-based. */
  index: number;
  /** The master bar it plays, 0-based. */
  sourceBar: number;
  startTick: Tick;
  endTick: Tick;
  timeSig: TimeSignature;
  section?: string;
}

/**
 * Identifier of a fret event: `"<tick>/<string>"`, where tick is the event's
 * unrolled start tick and string is our string number (1 = highest), for
 * example `"3840/2"`. Unique because no two events start on one string at one
 * tick, and derivable by hand, so hand-written golden event tables can contain
 * it.
 * @public
 */
export type FretEventId = `${number}/${number}`;

/**
 * How an event's note is sounded.
 * @public
 */
export type EventVia = "pick" | "hammer" | "pull" | "slide" | "tap" | "tie";

/**
 * Where a finger assignment came from.
 * @public
 */
export type FingerSource = "file" | "inferred";

/**
 * A pitch curve: piecewise linear, ticks relative to the event start. Has a
 * point at tick 0 and one at the event's duration.
 * @public
 */
export interface PitchCurve {
  points: { tick: Tick; semitones: Semitones }[];
}

/**
 * Kind of slide on an event.
 * @public
 */
export type SlideKind = "legato" | "shift" | "in" | "out";

/**
 * A slide on an event. Ticks are relative to the event start. "min(25%, 120
 * ms)" below means the shorter of 25% of the event's duration and 120 ms at
 * the local tempo, in ticks.
 *
 * - `legato` and `shift` (on the origin event): travel from the event's fret
 *   to the destination's fret over the last min(25%, 120 ms) of the origin's
 *   duration; `endTick` is the duration.
 * - `in`: a two-fret travel into the event's fret over the first
 *   min(25%, 120 ms); `fromFret` is fret - 2 for a slide in from below or
 *   fret + 2 for one from above, `toFret` is the event's fret, `startTick` is 0.
 * - `out`: a two-fret travel away from the event's fret over the last
 *   min(25%, 120 ms); `toFret` is fret - 2 for a slide out down (clamped at 0)
 *   or fret + 2 for one up, `endTick` is the duration.
 * @public
 */
export interface EventSlide {
  /** Fret the travel starts from: the event's fret for legato, shift and out; two frets below or above it for in. */
  fromFret: FretNumber;
  /** Fret the travel ends at: the destination's fret for legato and shift, the event's fret for in, two frets away for out. */
  toFret: FretNumber;
  /** Ticks after the event start where the travel begins. */
  startTick: Tick;
  /** Ticks after the event start where the travel ends (the event's duration for legato, shift and out). */
  endTick: Tick;
  kind: SlideKind;
}

/**
 * Vibrato on an event.
 * @public
 */
export interface EventVibrato {
  depth: VibratoDepth;
  /** Ticks after the event start where vibrato begins: min(150 ms, 25% of the duration). */
  startTick: Tick;
}

/**
 * Technique flags of an event.
 * @public
 */
export interface EventFlags {
  palmMute: boolean;
  letRing: boolean;
  dead: boolean;
  ghost: boolean;
  staccato: boolean;
  harmonic?: Harmonic;
  accent: Accent;
}

/**
 * Strum direction.
 * @public
 */
export type StrumDirection = "down" | "up";

/**
 * Position of an event inside a strummed group.
 * @public
 */
export interface EventStrum {
  dir: StrumDirection;
  /** 0-based order in which the strum reaches this string. */
  index: number;
  /** Number of strings in the strum. */
  of: number;
}

/**
 * Back-reference from an event to the beat it came from, for the ribbon.
 * @public
 */
export interface EventSource {
  /** Unrolled bar index, 0-based. */
  bar: number;
  /** Voice index within the bar. */
  voice: number;
  /** Beat index within the voice. */
  beat: number;
}

/**
 * One sounding note on the neck.
 * @public
 */
export interface FretEvent {
  id: FretEventId;
  /** Unrolled start tick. */
  tick: Tick;
  /** Includes tied continuation. */
  duration: Tick;
  string: StringNumber;
  fret: FretNumber;
  midi: MidiNote;
  finger?: Finger;
  /** Present exactly when `finger` is present. */
  fingerSource?: FingerSource;
  /** 0 to 1; present for inferred fingers. Fingers are never shown as fact at low confidence. */
  fingerConfidence?: number;
  via: EventVia;
  /** Bends; absent when the pitch never moves. */
  pitch?: PitchCurve;
  vibrato?: EventVibrato;
  slide?: EventSlide;
  flags: EventFlags;
  strum?: EventStrum;
  src: EventSource;
}

/**
 * Events that start together (a chord, a double-stop): the unit of a step.
 * @public
 */
export interface EventGroup {
  tick: Tick;
  /** Indices into `Timeline.events`, ascending. */
  events: number[];
  /** Unrolled bar index of the group. */
  bar: number;
}

/**
 * Where a chord span's harmony came from.
 * @public
 */
export type ChordSpanSource = "file" | "inferred";

/**
 * Harmony over a span of ticks.
 * @public
 */
export interface ChordSpan {
  startTick: Tick;
  endTick: Tick;
  chord: ChordSymbol;
  source: ChordSpanSource;
}

/**
 * A span where one hand position covers every fretted note.
 * @public
 */
export interface HandPosition {
  startTick: Tick;
  endTick: Tick;
  /** Fret under the index finger. The position covers `anchorFret - 1` to `anchorFret + 4`. */
  anchorFret: FretNumber;
  /** Frets covered without a stretch (4). */
  span: number;
}

/**
 * What the player consumes: one track of a score unrolled into playback order
 * (repeats expanded) and flattened to events.
 * @public
 */
export interface Timeline {
  ppq: Ppq;
  /** Id of the score track compiled. */
  trackId: string;
  tempo: TempoMap;
  bars: BarSpan[];
  /** Sorted by tick; never two sounding on one string at once. */
  events: FretEvent[];
  groups: EventGroup[];
  chords: ChordSpan[];
  /** Empty until hand positions are inferred. */
  hands: HandPosition[];
  instrument: Instrument;
  /** Key from the score's key signature when it has one. */
  key?: Key;
  /** End tick of the last bar. */
  endTick: Tick;
  confidence: Confidence;
}

/**
 * Options for `compile`. The bars' swing or triplet feel is always applied
 * when compiling (02 section 11); there is no switch for it.
 * @public
 */
export interface CompileOptions {
  /** Confidence to carry into the timeline, usually the compiled track's `ImportTrackSummary.confidence` (default all 1). */
  confidence?: Confidence;
}

/**
 * Failure codes of `compile`.
 * @public
 */
export type CompileFailure = "unknown-track" | "percussion-track" | UnrollFailure;
