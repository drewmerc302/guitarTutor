/**
 * Fingering inference (02 section 5.3 item 2, 03 section 5.3).
 *
 * A file's own fingering wins: an event whose finger did not come from `inferFingers` (its
 * `fingerSource` is `file`) is returned as the same object, never rewritten (HP-6). Every other
 * event gets a finger marked `inferred` with a confidence:
 *
 * - Open string (fret 0): finger 0, no fretting finger; confidence 1.
 * - Tapped note: left without a finger (the picking hand sounds it).
 * - Fretted note: with `anchor` the anchor of the hand position at the event's tick,
 *   finger = fret - anchor + 1, clamped to 1 to 4. Confidence is high when the fret lies in
 *   `anchor` to `anchor + 3`, lower for a stretch (`anchor - 1` or `anchor + 4`), lowest for a
 *   fret outside the position.
 * - Bend override: a bent note (a pitch curve that moves) takes the ring finger when the anchor
 *   allows it, that is when its fret is `anchor + 1` to `anchor + 3`, one fret either side of
 *   the ring finger's own fret, so the ring finger can reach it with the middle and index behind
 *   it. At `anchor + 2` this is the plain rule (HP-5); at `anchor + 1` and `anchor + 3` it
 *   overrides the middle finger and the pinky, with a slightly lower confidence. At
 *   `anchor - 1`, `anchor` and `anchor + 4` the plain rule stands.
 * - Barre override: inferred notes on one fret, on adjacent strings, in the same group or in
 *   consecutive groups, within one hand position, form a barre and all take the finger and
 *   in-position confidence the plain rule gives the shared fret. The bend override does not
 *   apply to a barre member, bent or not.
 *
 * Events whose tick lies in no position take the nearest earlier position (or the first, before
 * it starts). With no positions at all, fretted notes get no finger.
 */

import type { Finger, FretEvent, HandPosition, Timeline } from "@gt/contracts";
import { deepFreeze, isFretted } from "./common.js";

/** Confidence of an inferred finger, by how the note sits in its hand position. */
const CONFIDENCE = {
  open: 1,
  inPosition: 0.9,
  bendReach: 0.7,
  stretch: 0.5,
  outside: 0.2,
} as const;

interface Inferred {
  finger: Finger;
  confidence: number;
}

function isBent(e: FretEvent): boolean {
  return e.pitch !== undefined && e.pitch.points.some((p) => p.semitones !== 0);
}

function clampFinger(n: number): Finger {
  return Math.min(4, Math.max(1, n)) as Finger;
}

/** Finger for one fretted note under one anchor, before the barre override. */
function fingerFor(e: FretEvent, anchor: number, inBarre: boolean): Inferred {
  const d = e.fret - anchor;
  if (!inBarre && isBent(e) && d >= 1 && d <= 3) {
    return { finger: 3, confidence: d === 2 ? CONFIDENCE.inPosition : CONFIDENCE.bendReach };
  }
  const confidence =
    d >= 0 && d <= 3 ? CONFIDENCE.inPosition : d === -1 || d === 4 ? CONFIDENCE.stretch : CONFIDENCE.outside;
  return { finger: clampFinger(d + 1), confidence };
}

/** Index of the position for a tick: the last one starting at or before it, else the first. */
function positionIndex(hands: readonly HandPosition[], tick: number): number {
  let lo = 0;
  let hi = hands.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((hands[mid] as HandPosition).startTick <= tick) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * A copy of the timeline with `hands` set and fingers inferred wherever the file gave none.
 * The result is deep-frozen; the input is never mutated.
 */
export function inferFingers(timeline: Timeline, hands: readonly HandPosition[]): Timeline {
  const sorted = hands.map((h) => ({ ...h })).sort((a, b) => a.startTick - b.startTick);
  const { events, groups } = timeline;

  const keepsFile = (e: FretEvent): boolean => e.finger !== undefined && e.fingerSource !== "inferred";
  const result: (Inferred | undefined)[] = new Array<Inferred | undefined>(events.length).fill(undefined);
  const handOf = new Int32Array(events.length).fill(-1);

  events.forEach((e, i) => {
    if (keepsFile(e) || e.via === "tap") return;
    if (e.fret === 0) {
      result[i] = { finger: 0, confidence: CONFIDENCE.open };
      return;
    }
    if (!isFretted(e) || sorted.length === 0) return;
    const h = positionIndex(sorted, e.tick);
    handOf[i] = h;
    result[i] = fingerFor(e, (sorted[h] as HandPosition).anchorFret, false);
  });

  // Barres: union-find over inferred fretted events, each set rooted at its lowest index.
  const parent = Int32Array.from({ length: events.length }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r] as number;
    return r;
  };
  const link = (x: number, y: number): void => {
    const ex = events[x];
    const ey = events[y];
    if (ex === undefined || ey === undefined) return;
    const hx = handOf[x] ?? -1;
    if (hx < 0 || hx !== handOf[y]) return;
    if (ex.fret !== ey.fret || Math.abs(ex.string - ey.string) !== 1) return;
    const rx = find(x);
    const ry = find(y);
    if (rx < ry) parent[ry] = rx;
    else if (ry < rx) parent[rx] = ry;
  };
  groups.forEach((g, k) => {
    const nextEvents = groups[k + 1]?.events ?? [];
    for (const [j, x] of g.events.entries()) {
      for (const y of g.events.slice(j + 1)) link(x, y);
      for (const y of nextEvents) link(x, y);
    }
  });

  const barreSize = new Map<number, number>();
  events.forEach((_, i) => {
    if ((handOf[i] ?? -1) >= 0) barreSize.set(find(i), (barreSize.get(find(i)) ?? 0) + 1);
  });

  const out = events.map((e, i) => {
    let inferred = result[i];
    if (inferred === undefined) return e;
    // A barre member takes the plain finger for the shared fret (same for every member); the
    // bend override applies only outside a barre.
    if ((handOf[i] ?? -1) >= 0 && (barreSize.get(find(i)) ?? 1) > 1) {
      inferred = fingerFor(e, (sorted[handOf[i] as number] as HandPosition).anchorFret, true);
    }
    return { ...e, finger: inferred.finger, fingerSource: "inferred" as const, fingerConfidence: inferred.confidence };
  });

  return deepFreeze({ ...timeline, events: out, hands: sorted });
}
