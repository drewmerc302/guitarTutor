/**
 * Pure audio plans (02 section 7, 03 section 9). What you see is what you
 * hear: the pitch automation of a guitar event is the same curve that moves
 * its marker.
 */

import type { StringNumber } from "./fretboard";
import type { BackingPlan, ClickLevel, DrumPiece, MetronomeConfig } from "./generators";
import type { Seconds, Tick } from "./score";
import type { MidiNote, Semitones } from "./theory";
import type { EventFlags, EventStrum, FretEvent, FretEventId, TempoMap, Timeline } from "./timeline";
import type { LoopRange } from "./transport";

/**
 * A voice of the audio sink.
 * @public
 */
export type AudioVoice = "guitar" | "bass" | "click" | "drum";

/**
 * Pitch automation of a guitar event: the bend curve in seconds plus vibrato.
 * @public
 */
export interface PitchAutomation {
  /** Times relative to the event start. */
  points: { time: Seconds; semitones: Semitones }[];
  vibrato?: {
    /** Peak pitch deviation. */
    depth: Semitones;
    /** Hertz. */
    rate: number;
    /** Seconds after the event start. */
    startTime: Seconds;
  };
}

/**
 * Fields every audio event has. Times are on the playback clock: seconds from
 * tick 0 at the plan's speed (speed 0.5 doubles every time and duration).
 * @public
 */
export interface AudioEventBase {
  time: Seconds;
  duration: Seconds;
  /** 0 to 1. */
  velocity: number;
}

/**
 * A guitar note.
 * @public
 */
export interface GuitarAudioEvent extends AudioEventBase {
  voice: "guitar";
  midi: MidiNote;
  string: StringNumber;
  /** The fret event it comes from. */
  eventId: FretEventId;
  /** Absent for dead notes and notes whose pitch never moves. */
  pitchAutomation?: PitchAutomation;
  /** `palm` filters the voice; `dead` is a noise burst of at most 60 ms. */
  mute?: "palm" | "dead";
  harmonic: boolean;
  /** Present for a note of another track than the chosen one ({@link SongBand}). */
  band?: BandPlace;
}

/**
 * Where a note of the band comes from: its strings are its own, not those of
 * the chosen track.
 * @public
 */
export interface BandPlace {
  /** Index in {@link SongBand.tracks}. */
  track: number;
  /** The instrument it is played on. */
  voice: "guitar" | "bass";
  strum?: EventStrum;
}

/**
 * A bass note.
 * @public
 */
export interface BassAudioEvent extends AudioEventBase {
  voice: "bass";
  midi: MidiNote;
}

/**
 * A metronome click.
 * @public
 */
export interface ClickAudioEvent extends AudioEventBase {
  voice: "click";
  level: ClickLevel;
}

/**
 * A drum hit.
 * @public
 */
export interface DrumAudioEvent extends AudioEventBase {
  voice: "drum";
  piece: DrumPiece;
  /** Present for a hit of a file's drum track, and for one of a backing on another piece of the kit: its General MIDI key, which says more than `piece`, the nearest of the three. */
  key?: MidiNote;
}

/**
 * One note of a backing comping strum (a `CompingStrum` expanded per pitch).
 * Notes of one strum are staggered in strum order by the audio planner.
 * @public
 */
export interface CompingAudioEvent extends AudioEventBase {
  voice: "comping";
  midi: MidiNote;
  /** Position in strum order, 0 first. */
  strumIndex: number;
}

/**
 * One scheduled sound.
 * @public
 */
export type AudioEvent =
  | GuitarAudioEvent
  | BassAudioEvent
  | ClickAudioEvent
  | DrumAudioEvent
  | CompingAudioEvent;

/**
 * A note of a {@link BandTrack}: what its sound needs of a fret event.
 * @public
 */
export type BandNote = Pick<FretEvent, "id" | "tick" | "duration" | "string" | "fret" | "midi" | "flags" | "pitch" | "vibrato" | "slide" | "strum">;

/**
 * A pitched track that plays along.
 * @public
 */
export interface BandTrack {
  voice: "guitar" | "bass";
  /** Sorted by tick. */
  notes: BandNote[];
}

/**
 * A hit of a file's drum tracks.
 * @public
 */
export interface BandHit {
  /** Unrolled start tick. */
  tick: Tick;
  /** General MIDI percussion key. */
  key: MidiNote;
  accent: EventFlags["accent"];
  ghost: boolean;
}

/**
 * The other tracks of a song, to play along with the chosen one. Their ticks
 * are those of its timeline: every track has the same bars and tempo.
 * @public
 */
export interface SongBand {
  tracks: BandTrack[];
  /** The hits of every drum track together, sorted by tick. */
  drums: BandHit[];
}

/**
 * A half-open time window `[t0, t1)` on the playback clock. Consecutive
 * windows neither drop nor duplicate an event.
 * @public
 */
export interface TimeRange {
  t0: Seconds;
  t1: Seconds;
}

/**
 * Everything `planWindow` plans from.
 * @public
 */
export interface AudioSources {
  /** The guitar track. */
  timeline?: Timeline;
  /**
   * The click. When `timeline` is also present (Play), the timeline wins on
   * timing: clicks follow its bar spans and tempo map, and `bpm`,
   * `beatsPerBar` and `beatUnit` are ignored; the other fields (levels,
   * subdivision, swing, silent bars) still apply. Without a timeline the
   * metronome's own tempo and meter drive the click.
   */
  metronome?: MetronomeConfig;
  /**
   * Drums that play the metronome's own bars: the `drums` of a round of whole
   * bars, which the metronome goes through again and again from its bar 1.
   * They follow its tempo, speed trainer, silent bars and timer, and are not
   * in its count-in. Only without a `timeline`.
   */
  metronomeDrums?: BackingPlan;
  backing?: BackingPlan;
  /** The other tracks of the song; they are timed by `timeline` and need one. */
  band?: SongBand;
  /** Tempo for `backing` (defaults to the timeline's). */
  tempo?: TempoMap;
  /** Playback speed, 0.25 to 1. */
  speed: number;
  /** No event crosses the loop point; events after B wrap to A. */
  loop?: LoopRange;
}
