/**
 * Tempo map: unrolled tick to seconds and back (03 section 5.1 step 1, TL-8, TL-13).
 */

import type {
  MasterBar,
  Result,
  Score,
  Seconds,
  TempoChange,
  TempoMap,
  TempoPoint,
  Tick,
  UnrollFailure,
  UnrolledBar,
} from "@gt/contracts";
import { unroll } from "@gt/score";

/** Ticks per quarter note. */
export const PPQ = 960;

/** Tempo used when a score carries none (bar 0 should always have one). */
const DEFAULT_BPM = 120;

/** Slowest and fastest tempo the map accepts; file tempos outside the range are clamped to it. */
const MIN_BPM = 1;
const MAX_BPM = 1000;

/** How close a computed tick must be to a whole tick to be reported as that whole tick. */
const TICK_SNAP = 1e-6;

/**
 * A bar's usable tempo changes, sorted by tick. A change with a non-finite tick, or a bpm that is
 * not a finite positive number, is ignored; ticks round to whole ticks from 0; bpm is clamped to
 * 1..1000 so a tiny or huge file tempo cannot overflow or collapse the seconds axis.
 */
function changesOf(mb: MasterBar | undefined): TempoChange[] {
  if (mb === undefined) return [];
  return mb.tempoChanges
    .filter((c) => Number.isFinite(c.tick) && Number.isFinite(c.bpm) && c.bpm > 0)
    .map((c) => ({ tick: Math.max(0, Math.round(c.tick)), bpm: Math.min(MAX_BPM, Math.max(MIN_BPM, c.bpm)) }))
    .sort((a, b) => a.tick - b.tick);
}

/**
 * Builds the tempo map of a score played in the given unrolled order.
 *
 * Each unrolled bar starts at the tempo its source bar starts with in source order (its own
 * change at tick 0, otherwise the tempo carried over from the bars before it), so a jump back
 * restores the tempo of the bar it lands on. Changes inside a bar follow at their ticks.
 * Points that do not change the tempo are dropped, and two changes at one tick keep the later.
 */
export function buildTempoMap(score: Score, bars: readonly UnrolledBar[]): TempoMap {
  const entry: number[] = [];
  let carried: number | undefined;
  for (const mb of score.masterBars) {
    // A change at or past the bar's end is never reached inside the bar, so it is neither played
    // nor carried into the next bar's starting tempo.
    const length = (mb.timeSig[0] * PPQ * 4) / mb.timeSig[1];
    const changes = changesOf(mb).filter((c) => c.tick < length);
    let start = carried;
    for (const c of changes) if (c.tick === 0) start = c.bpm;
    const startBpm = start ?? changes[0]?.bpm ?? DEFAULT_BPM;
    entry.push(startBpm);
    carried = changes[changes.length - 1]?.bpm ?? startBpm;
  }

  const raw: { tick: Tick; bpm: number }[] = [];
  const push = (tick: Tick, bpm: number): void => {
    const last = raw[raw.length - 1];
    if (last !== undefined && last.tick === tick) last.bpm = bpm;
    else raw.push({ tick, bpm });
  };
  for (const bar of bars) {
    push(bar.startTick, entry[bar.sourceBar] ?? DEFAULT_BPM);
    const length = bar.endTick - bar.startTick;
    for (const c of changesOf(score.masterBars[bar.sourceBar])) {
      if (c.tick < length) push(bar.startTick + c.tick, c.bpm);
    }
  }
  if (raw.length === 0 || (raw[0] as { tick: Tick }).tick !== 0) raw.unshift({ tick: 0, bpm: entry[0] ?? DEFAULT_BPM });

  const points: TempoPoint[] = [];
  for (const r of raw) {
    const prev = points[points.length - 1];
    if (prev !== undefined && prev.bpm === r.bpm) continue;
    const seconds = prev === undefined ? 0 : prev.seconds + ((r.tick - prev.tick) * 60) / (prev.bpm * PPQ);
    points.push({ tick: r.tick, bpm: r.bpm, seconds });
  }
  return { points };
}

/**
 * The tempo map of a score, in unrolled (playback) ticks. Fails when the score's repeat
 * structure cannot be unrolled.
 * @public
 */
export function tempoMap(score: Score): Result<TempoMap, UnrollFailure> {
  const unrolled = unroll(score);
  if (!unrolled.ok) return unrolled;
  return { ok: true, value: buildTempoMap(score, unrolled.value.bars) };
}

/** Index of the last point whose `key` is at or before `value`; 0 when every point is after it. */
function segmentIndex(points: readonly TempoPoint[], value: number, key: "tick" | "seconds"): number {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((points[mid] as TempoPoint)[key] <= value) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const FALLBACK: TempoPoint = { tick: 0, bpm: DEFAULT_BPM, seconds: 0 };

/**
 * Seconds at an unrolled tick (speed 1). Piecewise linear and continuous; ticks before 0 (a
 * count-in) use the first tempo and ticks past the last point keep the last tempo. A non-finite
 * tick never gives NaN: NaN gives 0 and an infinite tick is returned unchanged.
 * @public
 */
export function ticksToSeconds(map: TempoMap, tick: Tick): Seconds {
  if (!Number.isFinite(tick)) return Number.isNaN(tick) ? 0 : tick;
  const p = map.points[segmentIndex(map.points, tick, "tick")] ?? FALLBACK;
  return p.seconds + ((tick - p.tick) * 60) / (p.bpm * PPQ);
}

/**
 * Unrolled tick at a time in seconds, the inverse of {@link ticksToSeconds}. The result is
 * fractional between ticks; a result within a millionth of a tick of a whole tick is that whole
 * tick, so `secondsToTicks(map, ticksToSeconds(map, t)) === t` for every whole tick `t`. A
 * non-finite time never gives NaN: NaN gives 0 and an infinite time is returned unchanged.
 * @public
 */
export function secondsToTicks(map: TempoMap, seconds: Seconds): Tick {
  if (!Number.isFinite(seconds)) return Number.isNaN(seconds) ? 0 : seconds;
  const p = map.points[segmentIndex(map.points, seconds, "seconds")] ?? FALLBACK;
  const tick = p.tick + ((seconds - p.seconds) * p.bpm * PPQ) / 60;
  const whole = Math.round(tick);
  return Math.abs(tick - whole) < TICK_SNAP ? whole : tick;
}
