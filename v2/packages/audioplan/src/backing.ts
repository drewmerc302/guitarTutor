import type {
  AudioSources,
  BackingPlan,
  BassAudioEvent,
  DrumAudioEvent,
  Seconds,
  TempoMap,
  TimeRange,
} from "@gt/contracts";
import { ticksToSeconds } from "@gt/timeline";
import { DRUM_SECONDS, TEMPO_PPQ } from "./constants.js";
import { loopSpan, planLooped } from "./loop.js";
import { clampSpeed, lowerBound } from "./time.js";

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** The tempo that times a backing plan: `sources.tempo`, else the timeline's. */
function tempoOf(sources: AudioSources): TempoMap | undefined {
  return sources.tempo ?? sources.timeline?.tempo;
}

/** Playback seconds of a tick of the plan, which counts `ppq` ticks a quarter; tempo maps count 960. */
function clockOf(plan: BackingPlan, tempo: TempoMap, speed: number): (tick: number) => Seconds {
  const scale = plan.ppq > 0 ? TEMPO_PPQ / plan.ppq : 1;
  return (tick) => ticksToSeconds(tempo, tick * scale) / speed;
}

/**
 * Events of a list sorted by tick that start in `[lo, hi)`. `make` builds the
 * event from a list item and its start time.
 */
function slice<T extends { tick: number }, E>(
  items: readonly T[],
  seconds: (tick: number) => Seconds,
  lo: Seconds,
  hi: Seconds,
  make: (item: T, time: Seconds) => E,
): E[] {
  const key = (i: number): number => seconds((items[i] as T).tick);
  const out: E[] = [];
  for (let i = lowerBound(items.length, key, lo); i < items.length && key(i) < hi; i++) {
    out.push(make(items[i] as T, key(i)));
  }
  return out;
}

/**
 * Drum events with start times in `[range.t0, range.t1)`, in time order, from
 * `sources.backing`. Hit times go through `sources.tempo` (default: the
 * timeline's) divided by speed; with neither, nothing is planned. A hit
 * lasts {@link DRUM_SECONDS} of playback time whatever the speed. The plan's
 * `drums` must be sorted by tick, as `backing` produces them.
 * @public
 */
export function drumEvents(sources: AudioSources, range: TimeRange): DrumAudioEvent[] {
  const plan = sources.backing;
  const tempo = tempoOf(sources);
  if (plan === undefined || tempo === undefined) return [];
  const speed = clampSpeed(sources.speed);
  const seconds = clockOf(plan, tempo, speed);
  const span = loopSpan(sources.loop, sources.timeline?.tempo ?? sources.tempo, speed);
  return planLooped(
    (lo, hi) =>
      slice(plan.drums, seconds, lo, hi, (h, time): DrumAudioEvent => ({
        voice: "drum",
        time,
        duration: DRUM_SECONDS,
        velocity: clamp01(h.velocity),
        piece: h.piece,
      })),
    span,
    range.t0,
    range.t1,
  );
}

/**
 * Bass events with start times in `[range.t0, range.t1)`, in time order, from
 * `sources.backing`, timed like {@link drumEvents}; a note lasts its written
 * duration through the tempo map divided by speed. The plan's `bass` must be
 * sorted by tick, as `backing` produces it.
 *
 * The plan's comping strums are not planned: an audio event for guitar needs
 * a string and a fret event id, which a strum (a list of pitches) does not
 * carry. See the report on WP-30.
 * @public
 */
export function bassEvents(sources: AudioSources, range: TimeRange): BassAudioEvent[] {
  const plan = sources.backing;
  const tempo = tempoOf(sources);
  if (plan === undefined || tempo === undefined) return [];
  const speed = clampSpeed(sources.speed);
  const seconds = clockOf(plan, tempo, speed);
  const span = loopSpan(sources.loop, sources.timeline?.tempo ?? sources.tempo, speed);
  return planLooped(
    (lo, hi) =>
      slice(plan.bass, seconds, lo, hi, (n, time): BassAudioEvent => ({
        voice: "bass",
        time,
        duration: seconds(n.tick + n.duration) - time,
        velocity: clamp01(n.velocity),
        midi: n.midi,
      })),
    span,
    range.t0,
    range.t1,
  );
}
