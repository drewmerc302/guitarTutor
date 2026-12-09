import type { FretEvent, HandPosition, Seconds, Tick, Timeline, TimeSignature } from "@gt/contracts";
import { DEFAULT_BPM, RETRIGGER_SECONDS, TRILL_INTERVAL_SECONDS, TRILL_MIN_STRIKES } from "./constants.js";

/** Largest index `k` with `arr[k] <= x`, or -1. `arr` is ascending. */
export function lastAtOrBefore(arr: readonly number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((arr[mid] as number) <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Smallest index `k` with `arr[k] >= x`, or `arr.length`. `arr` is ascending. */
export function firstAtOrAfter(arr: readonly number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((arr[mid] as number) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Ticks per counted beat of a time signature (the transport's rule). */
export function beatTicksOf(timeSig: TimeSignature, ppq: number): number {
  const [beats, unit] = timeSig;
  const compound = beats > 3 && beats % 3 === 0;
  if (unit === 8) return compound ? (3 * ppq) / 2 : ppq / 2;
  if (unit === 16) return compound ? (3 * ppq) / 4 : ppq / 4;
  return ppq;
}

/** Lookup structures of one timeline, built once and cached by object identity. */
export interface TimelineIndex {
  events: readonly FretEvent[];
  eventTicks: number[];
  /** Per string number, the event indices on that string in tick order. */
  byString: number[][];
  /** Per string number, those events' start ticks. */
  startsByString: number[][];
  /** Per event: tick where its marker stops showing (its end, or earlier under the retrigger rule). */
  visibleEnd: number[];
  /** Per event: the previous event on its string, or -1. */
  prevSame: number[];
  /** Per event: part of a trill or tremolo. */
  trill: boolean[];
  maxDuration: number;
  groupTicks: number[];
  barStarts: number[];
  hands: HandPosition[];
  handStarts: number[];
  /**
   * Seconds at a tick through the tempo map (speed 1), piecewise linear;
   * ticks before the first point use the first tempo. The timeline's
   * `ticksToSeconds` rule; lens keeps its own copy so it needs no runtime
   * import from `timeline`.
   */
  seconds(tick: Tick): Seconds;
}

const cache = new WeakMap<Timeline, TimelineIndex>();

/**
 * The index of a timeline. Timelines are immutable (compile deep-freezes
 * them), so the cache keyed by object identity is invisible to callers.
 */
export function indexOf(timeline: Timeline): TimelineIndex {
  const hit = cache.get(timeline);
  if (hit !== undefined) return hit;
  const built = build(timeline);
  cache.set(timeline, built);
  return built;
}

function build(timeline: Timeline): TimelineIndex {
  const { events, ppq, tempo } = timeline;
  const points = tempo.points;
  const tempoTicks = points.map((p) => p.tick);
  const tempoSeconds = points.map((p) => p.seconds);
  const seconds = (tick: Tick): Seconds => {
    const p = points[Math.max(0, lastAtOrBefore(tempoTicks, tick))];
    if (p === undefined) return (tick * 60) / (DEFAULT_BPM * ppq);
    return p.seconds + ((tick - p.tick) * 60) / (p.bpm * ppq);
  };
  const tickAt = (s: Seconds): Tick => {
    const p = points[Math.max(0, lastAtOrBefore(tempoSeconds, s))];
    if (p === undefined) return (s * DEFAULT_BPM * ppq) / 60;
    return p.tick + ((s - p.seconds) * p.bpm * ppq) / 60;
  };

  const strings = events.reduce((m, e) => Math.max(m, e.string), timeline.instrument.tuning.length);
  const byString: number[][] = Array.from({ length: strings + 1 }, () => []);
  events.forEach((e, i) => (byString[e.string] as number[]).push(i));
  for (const list of byString) list.sort((a, b) => (events[a] as FretEvent).tick - (events[b] as FretEvent).tick || a - b);
  const startsByString = byString.map((list) => list.map((i) => (events[i] as FretEvent).tick));

  const visibleEnd = events.map((e) => e.tick + e.duration);
  const prevSame = events.map(() => -1);
  const trill = events.map(() => false);
  for (const list of byString) {
    markTrills(list, events, seconds, trill);
    for (let k = 1; k < list.length; k++) prevSame[list[k] as number] = list[k - 1] as number;
    for (let k = 0; k + 1 < list.length; k++) {
      const i = list[k] as number;
      const e = events[i] as FretEvent;
      const next = events[list[k + 1] as number] as FretEvent;
      if (next.fret !== e.fret || next.via === "tie" || trill[i] === true) continue;
      const strike = seconds(next.tick);
      if (strike - seconds(e.tick + e.duration) < RETRIGGER_SECONDS) {
        visibleEnd[i] = Math.min(visibleEnd[i] as number, tickAt(strike - RETRIGGER_SECONDS));
      }
    }
  }

  const hands = [...timeline.hands].sort((a, b) => a.startTick - b.startTick);
  return {
    events,
    eventTicks: events.map((e) => e.tick),
    byString,
    startsByString,
    visibleEnd,
    prevSame,
    trill,
    maxDuration: events.reduce((m, e) => Math.max(m, e.duration), 0),
    groupTicks: timeline.groups.map((g) => g.tick),
    barStarts: timeline.bars.map((b) => b.startTick),
    hands,
    handStarts: hands.map((h) => h.startTick),
    seconds,
  };
}

/**
 * Marks runs of at least {@link TRILL_MIN_STRIKES} strikes on one string,
 * each less than {@link TRILL_INTERVAL_SECONDS} after the one before, on at
 * most two frets (a trill alternates two frets; a tremolo repeats one).
 */
function markTrills(
  list: readonly number[],
  events: readonly FretEvent[],
  seconds: (t: Tick) => Seconds,
  out: boolean[],
): void {
  const close = (from: number, to: number): void => {
    if (to - from + 1 < TRILL_MIN_STRIKES) return;
    for (let k = from; k <= to; k++) out[list[k] as number] = true;
  };
  let start = 0;
  let frets = new Set<number>();
  list.forEach((i, k) => {
    const e = events[i] as FretEvent;
    if (k === 0) {
      frets = new Set([e.fret]);
      return;
    }
    const prev = events[list[k - 1] as number] as FretEvent;
    const fast = seconds(e.tick) - seconds(prev.tick) < TRILL_INTERVAL_SECONDS;
    if (fast && (frets.has(e.fret) || frets.size < 2)) {
      frets.add(e.fret);
      return;
    }
    close(start, k - 1);
    if (fast) {
      start = k - 1;
      frets = new Set([prev.fret, e.fret]);
    } else {
      start = k;
      frets = new Set([e.fret]);
    }
  });
  close(start, list.length - 1);
}
