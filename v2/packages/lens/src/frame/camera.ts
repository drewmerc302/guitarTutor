import type { CameraPolicy, FretEvent, FretWindow, Tick, Timeline, Viewport } from "@gt/contracts";
import { targetOf } from "./active.js";
import { CAMERA_MARGIN } from "./constants.js";
import { indexOf, lastAtOrBefore, type TimelineIndex } from "./timeline-index.js";

interface Schedule {
  list: Viewport[];
  ticks: number[];
}

const schedules = new WeakMap<Timeline, Schedule>();

function fullNeck(timeline: Timeline): FretWindow {
  return { loFret: 0, hiFret: timeline.instrument.frets };
}

/**
 * The window the follow camera wants at `tick`: the hand position in force
 * (the last one starting at or before the tick, else the first), which covers
 * `anchorFret - 1` to `anchorFret + span`, plus {@link CAMERA_MARGIN} frets
 * each side, clamped to the neck. The whole neck when there are no hand
 * positions.
 */
function wanted(timeline: Timeline, ix: TimelineIndex, tick: Tick): FretWindow {
  const hand = ix.hands[Math.max(0, lastAtOrBefore(ix.handStarts, tick))];
  if (hand === undefined) return fullNeck(timeline);
  const frets = timeline.instrument.frets;
  const loFret = Math.max(0, hand.anchorFret - 1 - CAMERA_MARGIN);
  const hiFret = Math.min(frets, hand.anchorFret + hand.span + CAMERA_MARGIN);
  return loFret < hiFret ? { loFret, hiFret } : fullNeck(timeline);
}

const same = (a: FretWindow, b: FretWindow): boolean => a.loFret === b.loFret && a.hiFret === b.hiFret;

/** Two bars after `since`, measured with the lengths of the bar holding it and the next one. */
function unlockTick(timeline: Timeline, ix: TimelineIndex, since: Tick): Tick {
  const bars = timeline.bars;
  const last = bars[bars.length - 1];
  if (last === undefined) return since + 8 * timeline.ppq;
  const k = Math.max(0, lastAtOrBefore(ix.barStarts, since));
  const length = (j: number): number => {
    const b = bars[j] ?? last;
    return b.endTick - b.startTick;
  };
  return since + length(k) + length(k + 1);
}

/** A bend sounding at `tick` that started before it (a bend starting on the tick does not hold the camera). */
function sustainedBend(ix: TimelineIndex, tick: Tick): boolean {
  for (let s = 1; s < ix.byString.length; s++) {
    const k = lastAtOrBefore(ix.startsByString[s] as number[], tick);
    const e = ix.events[(ix.byString[s] as number[])[k] ?? -1] as FretEvent | undefined;
    if (e !== undefined && e.tick < tick && tick < e.tick + e.duration && targetOf(e) !== 0) return true;
  }
  return false;
}

function viewport(w: FretWindow, sinceTick: Tick): Viewport {
  return Object.freeze({ loFret: w.loFret, hiFret: w.hiFret, sinceTick });
}

/** One step of the follow policy from `prev` to `tick`. */
function follow(timeline: Timeline, ix: TimelineIndex, prev: Viewport, tick: Tick): Viewport {
  const w = wanted(timeline, ix, tick);
  if (same(w, prev)) return prev;
  if (tick >= prev.sinceTick) {
    if (tick < unlockTick(timeline, ix, prev.sinceTick)) return prev;
    if (sustainedBend(ix, tick)) return prev;
  }
  return viewport(w, tick);
}

/**
 * The follow camera as playback from tick 0 sees it: every viewport change in
 * order, found by stepping the policy through every tick where the wanted
 * window or a hold can change (hand starts, group starts, event ends, and the
 * end of each two-bar hold). Cached per timeline.
 */
function schedule(timeline: Timeline, ix: TimelineIndex): Schedule {
  const hit = schedules.get(timeline);
  if (hit !== undefined) return hit;
  const ticks = [
    ...new Set([...ix.handStarts, ...ix.groupTicks, ...ix.events.map((e) => e.tick + e.duration)]),
  ]
    .filter((t) => t > 0)
    .sort((a, b) => a - b);
  let vp = viewport(wanted(timeline, ix, 0), 0);
  const out: Viewport[] = [vp];
  let p = 0;
  let retry = Infinity;
  for (;;) {
    const t = Math.min(ticks[p] ?? Infinity, retry);
    if (t === Infinity) break;
    if (ticks[p] === t) p++;
    if (retry === t) retry = Infinity;
    const next = follow(timeline, ix, vp, t);
    if (next !== vp) {
      out.push(next);
      vp = next;
    } else if (!same(wanted(timeline, ix, t), vp)) {
      const unlock = unlockTick(timeline, ix, vp.sinceTick);
      if (unlock > t) retry = Math.min(retry, unlock);
    }
  }
  const built: Schedule = { list: Object.freeze(out) as Viewport[], ticks: out.map((v) => v.sinceTick) };
  schedules.set(timeline, built);
  return built;
}

function scheduled(timeline: Timeline, ix: TimelineIndex, tick: Tick): Viewport {
  const { list, ticks } = schedule(timeline, ix);
  return list[Math.max(0, lastAtOrBefore(ticks, tick))] as Viewport;
}

/** The frame's camera: the follow schedule's window at `tick`. */
export function cameraAt(timeline: Timeline, ix: TimelineIndex, tick: Tick): FretWindow {
  const v = scheduled(timeline, ix, tick);
  return { loFret: v.loFret, hiFret: v.hiFret };
}

/**
 * The camera viewport at `tick` under `policy` (02 section 5.2, FR-11).
 *
 * - `full`: frets 0 to the instrument's last fret, never scrolling: `prev` is
 *   returned unchanged when it already shows the whole neck, else a new
 *   viewport set at `tick`.
 * - `follow`: the hand position in force at `tick` (it covers `anchorFret - 1`
 *   to `anchorFret + span`) plus one fret of margin each side, clamped to the
 *   neck; the whole neck when the timeline has no hand positions. With `prev`,
 *   `prev` is returned unchanged (same object) while its window is the wanted
 *   one, until two bars after `prev.sinceTick` (the lengths of the bar holding
 *   it and the next), and while a bend that started before `tick` is still
 *   sounding; otherwise a new viewport with `sinceTick = tick`. A `tick`
 *   before `prev.sinceTick` (a seek back) changes at once. Without `prev`,
 *   the viewport playback from tick 0 would show at `tick` (the same one the
 *   frame's `camera` reports), so seeking lands on a consistent camera.
 *
 * Pure; results are frozen; inputs are never mutated.
 * @public
 */
export function viewportFor(timeline: Timeline, tick: Tick, policy: CameraPolicy, prev?: Viewport): Viewport {
  if (policy === "full") {
    const w = fullNeck(timeline);
    return prev !== undefined && same(prev, w) ? prev : viewport(w, tick);
  }
  const ix = indexOf(timeline);
  return prev === undefined ? scheduled(timeline, ix, tick) : follow(timeline, ix, prev, tick);
}
