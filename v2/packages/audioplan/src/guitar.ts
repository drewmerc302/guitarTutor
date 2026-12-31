import type { BandNote, BandPlace, EventFlags, GuitarAudioEvent, LoopRange, Seconds, TempoMap, TimeRange, Timeline } from "@gt/contracts";
import { automationOf, clipAutomation } from "./automation.js";
import { DEAD_MAX_SECONDS, STACCATO_FRACTION } from "./constants.js";
import { loopSpan, planLooped } from "./loop.js";
import { clampSpeed, lowerBound, playSeconds, playSpan } from "./time.js";

/**
 * Options of the per-voice planners.
 * @public
 */
export interface PlanOptions {
  /** Playback speed, 0.25 to 1 (default 1; values outside are clamped). */
  speed?: number;
  /** No event crosses the loop point; events after B wrap to A. */
  loop?: LoopRange;
}

/** Velocity of an unaccented note. */
const BASE_VELOCITY = 0.7;
/** Added for an accent and for a heavy accent. */
const ACCENT_BOOST: readonly [none: number, accent: number, heavy: number] = [0, 0.15, 0.3];
/** Multipliers for the flags that make a note quieter. */
const GHOST_FACTOR = 0.55;
const PALM_FACTOR = 0.85;
const DEAD_FACTOR = 0.8;

/**
 * Velocity (0 to 1) of a guitar note from its flags: 0.7 unaccented, plus 0.15
 * for an accent and 0.3 for a heavy accent; a ghost note is 0.55 of that, a
 * palm-muted note 0.85 and a dead note 0.8 (they multiply); capped at 1.
 * @public
 */
export function velocityOf(flags: EventFlags): number {
  let v = BASE_VELOCITY + (ACCENT_BOOST[flags.accent] ?? 0);
  if (flags.ghost) v *= GHOST_FACTOR;
  if (flags.palmMute) v *= PALM_FACTOR;
  if (flags.dead) v *= DEAD_FACTOR;
  return Math.min(1, Math.max(0, v));
}

/** One fret event as a guitar audio event at `speed`, on the unlooped clock. */
function build(e: BandNote, tempo: TempoMap, speed: number): GuitarAudioEvent {
  const full = playSpan(tempo, e.tick, e.duration, speed);
  let duration = e.flags.staccato ? full * STACCATO_FRACTION : full;
  if (e.flags.dead) duration = Math.min(duration, DEAD_MAX_SECONDS);

  const out: GuitarAudioEvent = {
    voice: "guitar",
    time: playSeconds(tempo, e.tick, speed),
    duration,
    velocity: velocityOf(e.flags),
    midi: e.midi,
    string: e.string,
    eventId: e.id,
    harmonic: e.flags.harmonic !== undefined,
  };
  if (e.flags.dead) out.mute = "dead";
  else if (e.flags.palmMute) out.mute = "palm";
  if (!e.flags.dead) {
    const automation = automationOf(e, tempo, speed, full);
    if (automation !== undefined) out.pitchAutomation = duration < full ? clipAutomation(automation, duration) : automation;
  }
  return out;
}

/**
 * Guitar events of a timeline whose start time lies in the half-open window
 * `[range.t0, range.t1)` of the playback clock, in time order.
 *
 * - Time: the event's start through the tempo map, divided by `speed`; the
 *   duration likewise. `midi` is the fret event's pitch (compile has applied
 *   capo and tuning). Velocity: see {@link velocityOf}. `harmonic` is
 *   `flags.harmonic` present; `mute` is `dead` (wins) or `palm`.
 * - A staccato note sounds half its duration. A dead note is cut to
 *   {@link DEAD_MAX_SECONDS} and has no automation.
 * - `pitchAutomation`: the bend curve in seconds (the points of the event's
 *   curve one for one), a slide's travel summed into it, and vibrato (depth in
 *   semitones, rate in Hz of playback time, onset in seconds). Absent when the
 *   pitch never moves.
 * - With a loop, an event that would cross B is cut at B (its automation with
 *   it) and the events that start in [A, B) play again on every later pass;
 *   see {@link planLooped}.
 *
 * Work is a binary search into the sorted events plus the events returned.
 * Pure: the timeline is not changed. A window that is empty, reversed or not
 * finite plans nothing.
 * @public
 */
export function guitarEvents(timeline: Timeline, range: TimeRange, opts: PlanOptions = {}): GuitarAudioEvent[] {
  const speed = clampSpeed(opts.speed ?? 1);
  const span = loopSpan(opts.loop, timeline.tempo, speed);
  return planLooped((lo, hi) => guitarSource(timeline.events, timeline.tempo, speed, lo, hi), span, range.t0, range.t1);
}

/** Those of `events` (sorted by tick) that start in `[lo, hi)` of the unlooped clock; `place` says where each comes from when that is the band. */
export function guitarSource(events: readonly BandNote[], tempo: TempoMap, speed: number, lo: Seconds, hi: Seconds, place?: (e: BandNote) => BandPlace): GuitarAudioEvent[] {
  const key = (i: number): number => playSeconds(tempo, (events[i] as BandNote).tick, speed);
  const out: GuitarAudioEvent[] = [];
  for (let i = lowerBound(events.length, key, lo); i < events.length && key(i) < hi; i++) {
    const e = events[i] as BandNote;
    const made = build(e, tempo, speed);
    out.push(place === undefined ? made : { ...made, band: place(e) });
  }
  return out;
}
