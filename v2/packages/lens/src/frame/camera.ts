import type { CameraPolicy, FretEvent, FretWindow, HandPosition, Tick, Timeline, Viewport } from "@gt/contracts";
import { targetOf } from "./active.js";
import { CAMERA_FRETS } from "./constants.js";
import { beatTicksOf, indexOf, lastAtOrBefore, type TimelineIndex } from "./timeline-index.js";

interface Schedule {
  list: Viewport[];
  ticks: number[];
}

const schedules = new WeakMap<Timeline, Schedule>();

function fullNeck(timeline: Timeline): FretWindow {
  return { loFret: 0, hiFret: timeline.instrument.frets };
}

/** The {@link CAMERA_FRETS}-fret window starting as near `loFret` as [`lowest`, `highest`] and the neck allow. */
function windowAt(timeline: Timeline, loFret: number, lowest = 0, highest = Infinity): FretWindow {
  const frets = timeline.instrument.frets;
  if (frets < CAMERA_FRETS) return fullNeck(timeline);
  const lo = Math.max(0, lowest, Math.min(loFret, highest, frets - CAMERA_FRETS + 1));
  return { loFret: lo, hiFret: lo + CAMERA_FRETS - 1 };
}

/** The first fret of a window centred on a hand, which covers `anchorFret - 1` to `anchorFret + span`. */
const centredOn = (hand: HandPosition): number => hand.anchorFret - 1 - Math.floor((CAMERA_FRETS - hand.span - 2) / 2);

const same = (a: FretWindow, b: FretWindow): boolean => a.loFret === b.loFret && a.hiFret === b.hiFret;

/** Notes that must share one window: those starting on one tick, plus everything that starts while a bend among them sounds. */
interface Cluster {
  tick: Tick;
  /** Latest end of its notes. */
  end: Tick;
  /** Latest end of its bent notes; the camera holds until then. */
  bendEnd: Tick;
  /** Fretted range; `hi` 0 when only open strings sound. */
  lo: number;
  hi: number;
  open: boolean;
}

/** A run of clusters shown in one window. */
interface Stretch {
  from: number;
  /** One past the last cluster. */
  to: number;
  lo: number;
  hi: number;
}

const fits = (lo: number, hi: number): boolean => hi - lo < CAMERA_FRETS;

/** The frets one note wants in view: its own, and its bend target when both fit one window. */
function reach(e: FretEvent, frets: number): [number, number] {
  const target = e.fret + Math.round(targetOf(e));
  const lo = Math.min(e.fret, target);
  const hi = Math.max(e.fret, target);
  return lo >= 1 && hi <= frets && fits(lo, hi) ? [lo, hi] : [e.fret, e.fret];
}

function clustersOf(timeline: Timeline, ix: TimelineIndex): Cluster[] {
  const frets = timeline.instrument.frets;
  const out: Cluster[] = [];
  let cur: Cluster | undefined;
  for (const e of ix.events) {
    if (cur === undefined || (e.tick !== cur.tick && e.tick >= cur.bendEnd)) {
      cur = { tick: e.tick, end: e.tick, bendEnd: e.tick, lo: Infinity, hi: 0, open: false };
      out.push(cur);
    }
    const end = e.tick + e.duration;
    cur.end = Math.max(cur.end, end);
    if (targetOf(e) !== 0) cur.bendEnd = Math.max(cur.bendEnd, end);
    if (e.fret === 0) {
      cur.open = true;
      continue;
    }
    const [lo, hi] = reach(e, frets);
    // A bend target that would widen the window past its size is left out; the note itself never is.
    const whole = fits(Math.min(cur.lo, lo), Math.max(cur.hi, hi));
    cur.lo = Math.min(cur.lo, whole ? lo : e.fret);
    cur.hi = Math.max(cur.hi, whole ? hi : e.fret);
  }
  return out;
}

/**
 * The fewest stretches whose notes each fit one window, then each boundary
 * brought forward to the first cluster of the same bar that already fits the
 * new window, so the view tends to move on bar lines.
 */
function stretchesOf(ix: TimelineIndex, clusters: readonly Cluster[]): Stretch[] {
  const out: Stretch[] = [];
  let cur: Stretch | undefined;
  clusters.forEach((c, i) => {
    if (cur !== undefined) {
      const lo = Math.min(cur.lo, c.lo);
      const hi = Math.max(cur.hi, c.hi);
      if (c.hi === 0 || cur.hi === 0 || fits(lo, hi)) {
        cur.lo = lo;
        cur.hi = hi;
        cur.to = i + 1;
        return;
      }
    }
    cur = { from: i, to: i + 1, lo: c.lo, hi: c.hi };
    out.push(cur);
  });
  for (let k = 1; k < out.length; k++) {
    const s = out[k] as Stretch;
    const before = out[k - 1] as Stretch;
    const bar = lastAtOrBefore(ix.barStarts, (clusters[s.from] as Cluster).tick);
    while (s.from - 1 > before.from) {
      const c = clusters[s.from - 1] as Cluster;
      const lo = Math.min(s.lo, c.lo);
      const hi = Math.max(s.hi, c.hi);
      if (lastAtOrBefore(ix.barStarts, c.tick) !== bar || !fits(lo, hi)) break;
      s.lo = lo;
      s.hi = hi;
      s.from--;
      before.to = s.from;
    }
  }
  return out;
}

/** The hand position in force for most of [`from`, `to`). */
function mainHand(ix: TimelineIndex, from: Tick, to: Tick): HandPosition | undefined {
  let best: HandPosition | undefined;
  let most = -1;
  for (let k = Math.max(0, lastAtOrBefore(ix.handStarts, from)); k < ix.hands.length; k++) {
    const hand = ix.hands[k] as HandPosition;
    if (k > 0 && hand.startTick >= to) break;
    const next = ix.handStarts[k + 1] ?? Infinity;
    const share = Math.min(to, next) - Math.max(from, hand.startTick);
    if (share > most) {
      most = share;
      best = hand;
    }
  }
  return best;
}

/** Places the {@link CAMERA_FRETS}-fret window of a stretch: all its notes in view, otherwise as near the hand as it can be. */
function place(timeline: Timeline, ix: TimelineIndex, clusters: readonly Cluster[], s: Stretch): FretWindow {
  const first = clusters[s.from] as Cluster;
  const last = clusters[s.to - 1] as Cluster;
  const hand = mainHand(ix, first.tick, last.end);
  if (s.hi === 0) return hand === undefined ? fullNeck(timeline) : windowAt(timeline, centredOn(hand));
  if (!fits(s.lo, s.hi)) return { loFret: s.lo, hiFret: s.hi };
  let open = false;
  for (let i = s.from; i < s.to; i++) open ||= (clusters[i] as Cluster).open;
  const wanted = open && s.hi < CAMERA_FRETS ? 0 : hand === undefined ? Math.floor((s.lo + s.hi + 1 - CAMERA_FRETS) / 2) : centredOn(hand);
  return windowAt(timeline, wanted, s.hi - CAMERA_FRETS + 1, s.lo);
}

function viewport(w: FretWindow, sinceTick: Tick): Viewport {
  return Object.freeze({ loFret: w.loFret, hiFret: w.hiFret, sinceTick });
}

/**
 * The follow camera's plan for the whole piece: every window in order with the
 * tick it takes effect. A window takes over when the last note before it ends,
 * at most one beat before its own first note, and no later than that note.
 * Cached per timeline.
 */
function schedule(timeline: Timeline, ix: TimelineIndex): Schedule {
  const hit = schedules.get(timeline);
  if (hit !== undefined) return hit;
  const clusters = clustersOf(timeline, ix);
  const out: Viewport[] = [];
  let end = 0;
  for (const s of stretchesOf(ix, clusters)) {
    const w = place(timeline, ix, clusters, s);
    const first = (clusters[s.from] as Cluster).tick;
    const bar = timeline.bars[Math.max(0, lastAtOrBefore(ix.barStarts, first))];
    const beat = bar === undefined ? timeline.ppq : beatTicksOf(bar.timeSig, timeline.ppq);
    const prev = out[out.length - 1];
    if (prev === undefined) out.push(viewport(w, 0));
    else if (!same(prev, w)) out.push(viewport(w, Math.max(first - beat, Math.min(first, end))));
    for (let i = s.from; i < s.to; i++) end = Math.max(end, (clusters[i] as Cluster).end);
  }
  if (out.length === 0) {
    const hand = ix.hands[0];
    out.push(viewport(hand === undefined ? fullNeck(timeline) : windowAt(timeline, centredOn(hand)), 0));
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
 * - `follow`: planned from the notes of the whole piece, so that every fretted
 *   note is in view when it starts, with its bend target. The window is 10 frets wide, placed as near
 *   the hand position as the notes allow; it widens only for notes sounding
 *   together (or during one bend) that need more. It moves as few times as
 *   that allows, on bar lines and in rests where it can, and never while a
 *   bend sounds. The plan depends only on the timeline and the tick, so
 *   playing, seeking and looping agree with each other and with the frame's
 *   `camera`, whatever `prev` is; the same object comes back until the next
 *   move.
 *   Without fretted notes it frames the first hand position; with neither, the
 *   whole neck.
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
  return scheduled(timeline, ix, tick);
}
