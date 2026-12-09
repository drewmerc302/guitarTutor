/**
 * Hand positions (02 section 5.3 item 1, 03 section 5.3): segment a timeline into spans where
 * one four-fret hand position covers every fretted note.
 *
 * Model. A position is named by its anchor, the fret under the index finger. Without a stretch
 * the four fingers take frets `anchor` to `anchor + 3`; the index may reach back one fret
 * (`anchor - 1`) or the pinky forward one (`anchor + 4`), so the position covers `anchor - 1`
 * to `anchor + 4` (the `HandPosition` contract). One position uses at most one of the two
 * reaches over its whole span: reaching back and forward at once would be a six-fret hand, not
 * "one four-fret hand position". So a span is coverable exactly when its fretted notes lie
 * within five consecutive frets. Open strings and tapped notes never constrain.
 *
 * Algorithm. Dynamic programming over the timeline's groups. The state at a group is the anchor
 * plus which reach the current span has used so far (none, back, forward). From one group to
 * the next the hand either keeps its anchor (allowed while the span uses at most one reach) or
 * changes position (any anchor, the same one included: a re-grip from one reach to the other).
 * The cost, compared lexicographically, is:
 *   1. the number of position changes (so the position count is minimal, HP-7);
 *   2. the number of stretched notes, fretted notes outside `anchor` to `anchor + 3` (this keeps
 *      the index on its natural fret instead of letting a box drift by one fret, and makes
 *      inferred fingers confident);
 *   3. total travel: the sum of |anchor difference| across the changes, so among plans with the
 *      same changes and stretches the hand moves the least;
 *   4. how late the changes come: the sum of change indices is maximised, so among otherwise
 *      equal plans every change lands on the first note that needs it (HP-2).
 * Remaining ties keep the current anchor, then take the lower anchor.
 *
 * Anchor choice. The DP fixes the spans. Each span's anchor is then re-picked among the anchors
 * that cover the span with the fewest stretched notes (the DP's own anchor is one of them, so
 * the cost does not change): prefer the lowest fret on the lowest-pitched string the span uses
 * (wp04 notes: the hand anchor is the lowest-string first fret, not the lowest fret overall),
 * then the lowest fret of the span, then the anchor closest to the previous span's (least
 * travel), then the lower anchor.
 *
 * A chord wider than five frets cannot be covered by any position. Such a group accepts the
 * anchors that cover most of its notes, uses no reach, and counts its other notes as stretched:
 * it never forces extra changes, and its out-of-reach notes get low-confidence fingers.
 *
 * Bounds. Anchors run from 1 to the instrument's fret count (or the highest fretted note, if
 * higher). With G groups and F anchors the DP is O(G x F^2) in time (a position change tries every
 * predecessor state to price its travel) and O(G x F) in memory (three reach states per anchor,
 * one back-pointer per state and group).
 */

import type { HandPosition, Timeline } from "@gt/contracts";
import { deepFreeze, isFretted } from "./common.js";

/** Frets covered without a stretch. */
const SPAN = 4;

/** Reach states; `BOTH` is never a valid state. */
const NONE = 0;
const BACK = 1;
const FWD = 2;
const BOTH = 3;
const MODES = 3;

/** Per-anchor reach (or -1 when the anchor cannot take the group) and stretched-note count. */
interface GroupFit {
  reach: Int8Array;
  stretch: Int32Array;
}

/** How each anchor 1..top takes one group's fretted frets. Index 0 is unused. */
function fitGroup(frets: readonly number[], top: number): GroupFit {
  const reach = new Int8Array(top + 1).fill(-1);
  const stretch = new Int32Array(top + 1);
  if (frets.length === 0) {
    reach.fill(NONE, 1);
    return { reach, stretch };
  }
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const f of frets) {
    lo = Math.min(lo, f);
    hi = Math.max(hi, f);
  }
  let any = false;
  for (let a = 1; a <= top; a++) {
    let s = 0;
    for (const f of frets) if (f < a || f > a + SPAN - 1) s++;
    stretch[a] = s;
    const covered = lo >= a - 1 && hi <= a + SPAN;
    const back = lo < a;
    const fwd = hi > a + SPAN - 1;
    if (covered && !(back && fwd)) {
      reach[a] = back ? BACK : fwd ? FWD : NONE;
      any = true;
    }
  }
  if (!any) {
    // Wider than any position: accept the anchors that cover the most notes.
    const coveredCount = (a: number): number => frets.filter((f) => f >= a - 1 && f <= a + SPAN).length;
    let most = 0;
    for (let a = 1; a <= top; a++) most = Math.max(most, coveredCount(a));
    for (let a = 1; a <= top; a++) if (coveredCount(a) === most) reach[a] = NONE;
  }
  return { reach, stretch };
}

/** Lexicographic (changes, stretches, travel, -sum of change indices) comparison; true if x < y. */
function better(
  c1: number,
  s1: number,
  t1: number,
  l1: number,
  c2: number,
  s2: number,
  t2: number,
  l2: number,
): boolean {
  if (c1 !== c2) return c1 < c2;
  if (s1 !== s2) return s1 < s2;
  if (t1 !== t2) return t1 < t2;
  return l1 < l2;
}

/**
 * Hand positions of a timeline, in tick order. Each position starts at the tick of its first
 * group and ends where the next one starts; the last ends at the timeline's end. Groups with no
 * fretted note belong to the position around them. A timeline with no fretted note has no
 * positions. The result is deep-frozen; the input is never mutated.
 */
export function handPositions(timeline: Timeline): HandPosition[] {
  const { groups, events } = timeline;
  const count = groups.length;
  const fretsOf = groups.map((g) =>
    g.events.flatMap((i) => {
      const e = events[i];
      return e !== undefined && isFretted(e) ? [e.fret] : [];
    }),
  );
  if (fretsOf.every((f) => f.length === 0)) return deepFreeze([]);

  let top = Math.max(1, timeline.instrument.frets);
  for (const fs of fretsOf) for (const f of fs) top = Math.max(top, f);
  const states = (top + 1) * MODES; // state = anchor * MODES + reach; anchor 0 unused

  const prev = new Int32Array(count * states).fill(-1);
  const changed = new Uint8Array(count * states);
  let chg = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
  let str = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
  let trav = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
  let late = new Float64Array(states).fill(Number.POSITIVE_INFINITY);

  const fit0 = fitGroup(fretsOf[0] ?? [], top);
  for (let a = 1; a <= top; a++) {
    const r = fit0.reach[a] as number;
    if (r < 0) continue;
    const s = a * MODES + r;
    chg[s] = 0;
    str[s] = fit0.stretch[a] as number;
    trav[s] = 0;
    late[s] = 0;
  }

  for (let i = 1; i < count; i++) {
    const fit = fitGroup(fretsOf[i] ?? [], top);
    const nChg = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
    const nStr = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
    const nTrav = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
    const nLate = new Float64Array(states).fill(Number.POSITIVE_INFINITY);
    const row = i * states;
    for (let a = 1; a <= top; a++) {
      const r = fit.reach[a] as number;
      if (r < 0) continue;
      const st = fit.stretch[a] as number;
      // Keep the anchor: the span's reach becomes m | r.
      for (let m = 0; m < MODES; m++) {
        const from = a * MODES + m;
        if (chg[from] === Number.POSITIVE_INFINITY) continue;
        const m2 = m | r;
        if (m2 === BOTH) continue;
        const to = a * MODES + m2;
        const c = chg[from] as number;
        const s2 = (str[from] as number) + st;
        const t = trav[from] as number;
        const l = late[from] as number;
        if (better(c, s2, t, l, nChg[to] as number, nStr[to] as number, nTrav[to] as number, nLate[to] as number)) {
          nChg[to] = c;
          nStr[to] = s2;
          nTrav[to] = t;
          nLate[to] = l;
          prev[row + to] = from;
          changed[row + to] = 0;
        }
      }
      // Change position: the travel depends on the predecessor's anchor, so try every
      // predecessor (strictly better only, so ties keep the anchor, then the lowest state).
      const to = a * MODES + r;
      for (let from = 0; from < states; from++) {
        if (chg[from] === Number.POSITIVE_INFINITY) continue;
        const c = (chg[from] as number) + 1;
        const s2 = (str[from] as number) + st;
        const t = (trav[from] as number) + Math.abs(a - Math.floor(from / MODES));
        const l = (late[from] as number) - i;
        if (better(c, s2, t, l, nChg[to] as number, nStr[to] as number, nTrav[to] as number, nLate[to] as number)) {
          nChg[to] = c;
          nStr[to] = s2;
          nTrav[to] = t;
          nLate[to] = l;
          prev[row + to] = from;
          changed[row + to] = 1;
        }
      }
    }
    chg = nChg;
    str = nStr;
    trav = nTrav;
    late = nLate;
  }

  // Best final state (ties: lower anchor), then walk back.
  let end = -1;
  for (let s = 0; s < states; s++) {
    if (chg[s] === Number.POSITIVE_INFINITY) continue;
    if (
      end < 0 ||
      better(
        chg[s] as number,
        str[s] as number,
        trav[s] as number,
        late[s] as number,
        chg[end] as number,
        str[end] as number,
        trav[end] as number,
        late[end] as number,
      )
    )
      end = s;
  }
  const anchorAt = new Int32Array(count);
  const startsSpan = new Uint8Array(count);
  startsSpan[0] = 1;
  let s = end;
  for (let i = count - 1; i >= 0; i--) {
    anchorAt[i] = Math.floor(s / MODES);
    if (i > 0) {
      startsSpan[i] = changed[i * states + s] as number;
      s = prev[i * states + s] as number;
    }
  }

  // Spans as [first group, last group].
  const spans: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    if (startsSpan[i] === 1) spans.push([i, i]);
    else (spans[spans.length - 1] as [number, number])[1] = i;
  }

  let lastEnd = timeline.endTick;
  for (const e of events) lastEnd = Math.max(lastEnd, e.tick + e.duration);

  const out: HandPosition[] = [];
  let prevAnchor: number | undefined;
  spans.forEach(([first, last], k) => {
    const anchor = pickAnchor(timeline, first, last, anchorAt[first] as number, prevAnchor, top);
    const startTick = (groups[first] as { tick: number }).tick;
    const next = spans[k + 1];
    const endTick = next === undefined ? lastEnd : (groups[next[0]] as { tick: number }).tick;
    out.push({ startTick, endTick, anchorFret: anchor, span: SPAN });
    prevAnchor = anchor;
  });
  return deepFreeze(out);
}

/** The anchor of one span: see the module comment for the order of preference. */
function pickAnchor(
  timeline: Timeline,
  first: number,
  last: number,
  dpAnchor: number,
  prevAnchor: number | undefined,
  top: number,
): number {
  const notes: { string: number; fret: number }[] = [];
  for (let g = first; g <= last; g++) {
    for (const i of timeline.groups[g]?.events ?? []) {
      const e = timeline.events[i];
      if (e !== undefined && isFretted(e)) notes.push({ string: e.string, fret: e.fret });
    }
  }
  if (notes.length === 0) return dpAnchor;
  let best = Number.POSITIVE_INFINITY;
  let candidates: number[] = [];
  for (let a = 1; a <= top; a++) {
    const back = notes.every((x) => x.fret >= a - 1 && x.fret <= a + SPAN - 1);
    const fwd = notes.every((x) => x.fret >= a && x.fret <= a + SPAN);
    if (!back && !fwd) continue;
    const stretched = notes.filter((x) => x.fret < a || x.fret > a + SPAN - 1).length;
    if (stretched < best) {
      best = stretched;
      candidates = [a];
    } else if (stretched === best) {
      candidates.push(a);
    }
  }
  if (candidates.length === 0) return dpAnchor; // a chord wider than any position
  const lowestString = Math.max(...notes.map((x) => x.string));
  const lowestStringFret = Math.min(...notes.filter((x) => x.string === lowestString).map((x) => x.fret));
  if (candidates.includes(lowestStringFret)) return lowestStringFret;
  const lowestFret = Math.min(...notes.map((x) => x.fret));
  if (candidates.includes(lowestFret)) return lowestFret;
  let pick = candidates[0] as number;
  if (prevAnchor !== undefined) {
    for (const a of candidates) if (Math.abs(a - prevAnchor) < Math.abs(pick - prevAnchor)) pick = a;
  }
  return pick;
}
