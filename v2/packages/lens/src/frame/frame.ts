import type {
  ActiveMarker,
  ContextMarker,
  FrameOptions,
  FretboardFrame,
  FretEvent,
  Fretted,
  LensTrack,
  ResolvedLensTrack,
  Tick,
  Timeline,
  UpcomingMarker,
} from "@gt/contracts";
import { clone, deepFreeze } from "../resolve/shared.js";
import { activeMarker, quantise, targetOf } from "./active.js";
import { cameraAt } from "./camera.js";
import { LAST_STRING_BENDING_DOWN, SUPPRESS_MIN_BEND } from "./constants.js";
import { fallbackLabeller, type Labeller, labellerFor } from "./labels.js";
import { beatTicksOf, firstAtOrAfter, indexOf, lastAtOrBefore, type TimelineIndex } from "./timeline-index.js";

const NO_MARKERS = Object.freeze([]) as unknown as ContextMarker[];
const NO_UPCOMING = Object.freeze([]) as unknown as UpcomingMarker[];

/** Position key of a cell: unique for strings up to 8 and frets up to 99. */
const cell = (string: number, fret: number): number => string * 100 + fret;

const keysOfMarkers = new WeakMap<readonly ContextMarker[], ReadonlySet<number>>();
const dimmedOf = new WeakMap<readonly ContextMarker[], ContextMarker[]>();

function keysOf(markers: readonly ContextMarker[]): ReadonlySet<number> {
  let keys = keysOfMarkers.get(markers);
  if (keys === undefined) {
    keys = new Set(markers.map((m) => cell(m.string, m.fret)));
    keysOfMarkers.set(markers, keys);
  }
  return keys;
}

/** The markers of a segment re-tiered `dimmed`: deep copies, built once per resolved array. */
function dimmedCopy(markers: readonly ContextMarker[]): ContextMarker[] {
  let out = dimmedOf.get(markers);
  if (out === undefined) {
    out = deepFreeze(markers.map((m): ContextMarker => ({ ...clone(m), tier: "dimmed" })));
    dimmedOf.set(markers, out);
  }
  return out;
}

/** Index of the segment in force at `tick`: the last starting at or before it, else the first; -1 for an empty track. */
function segmentAt(track: LensTrack, tick: Tick): number {
  if (track.length === 0) return -1;
  let k = 0;
  for (let i = 0; i < track.length; i++) if ((track[i]?.startTick ?? Infinity) <= tick) k = i;
  return k;
}

/** Length in ticks of the bar holding `tick` (bar 0 before the start, the last bar after the end). */
function barLengthAt(timeline: Timeline, ix: TimelineIndex, tick: Tick): number {
  const b = timeline.bars[Math.max(0, lastAtOrBefore(ix.barStarts, tick))];
  return b === undefined ? 4 * timeline.ppq : b.endTick - b.startTick;
}

/** Event indices whose markers show at `tick`: `tick <= t < visible end`, at most one per string. */
function activeAt(ix: TimelineIndex, tick: Tick): number[] {
  const out: number[] = [];
  for (let s = 1; s < ix.byString.length; s++) {
    const k = lastAtOrBefore(ix.startsByString[s] as number[], tick);
    if (k < 0) continue;
    const i = (ix.byString[s] as number[])[k] as number;
    if (tick < (ix.visibleEnd[i] as number)) out.push(i);
  }
  return out.sort((a, b) => a - b);
}

const byPosition = (a: Fretted, b: Fretted): number => b.string - a.string || a.fret - b.fret;

/**
 * Notes outside the segment's pattern and its dimmed markers that sound within one bar either side
 * of `tick` (02 section 5.2: from one bar before first use to one bar after
 * last use), one marker per position, dead notes excluded.
 */
function visitingAt(
  ix: TimelineIndex,
  tick: Tick,
  bar: number,
  shown: (key: number) => boolean,
  labels: Labeller,
): ContextMarker[] {
  const lo = tick - bar;
  const seen = new Set<number>();
  const out: ContextMarker[] = [];
  for (let i = lastAtOrBefore(ix.eventTicks, tick + bar); i >= 0; i--) {
    const e = ix.events[i] as FretEvent;
    if (e.tick + ix.maxDuration < lo) break;
    if (e.tick + e.duration < lo || e.flags.dead) continue;
    const key = cell(e.string, e.fret);
    if (shown(key) || seen.has(key)) continue;
    seen.add(key);
    const chordDegree = labels.chordDegree(e.midi);
    out.push({
      string: e.string,
      fret: e.fret,
      role: labels.role(e.midi),
      tier: "current",
      labels: {
        degree: labels.degree(e.midi),
        note: labels.note(e.midi),
        ...(chordDegree === undefined ? {} : { chordDegree }),
      },
    });
  }
  return out.length === 0 ? NO_MARKERS : out.sort(byPosition);
}

/**
 * Positions of drawn markers that an active marker's travel covers (03
 * section 6.2 step 7): for a bend of at least {@link SUPPRESS_MIN_BEND}
 * semitones on a fretted note, the neighbouring string at the same fret on
 * the deflection side (strings 1 to 3 toward the higher-numbered string, the
 * rest toward the lower-numbered); for a slide, every fret of its path on its
 * string except the event's own. Held for the life of the event. Positions
 * occupied by an active marker are left out, so siblings of a double-stop
 * bend or a unison partner never suppress each other.
 */
function suppressedAt(
  ix: TimelineIndex,
  active: readonly number[],
  strings: number,
  drawn: (key: number) => boolean,
): Fretted[] {
  const occupied = new Set(active.map((i) => cell((ix.events[i] as FretEvent).string, (ix.events[i] as FretEvent).fret)));
  const seen = new Set<number>();
  const out: Fretted[] = [];
  const consider = (string: number, fret: number): void => {
    const key = cell(string, fret);
    if (string < 1 || string > strings || fret < 0 || seen.has(key) || occupied.has(key) || !drawn(key)) return;
    seen.add(key);
    out.push({ string, fret });
  };
  for (const i of active) {
    const e = ix.events[i] as FretEvent;
    if (e.fret > 0 && Math.abs(targetOf(e)) >= SUPPRESS_MIN_BEND) {
      consider(e.string <= LAST_STRING_BENDING_DOWN ? e.string + 1 : e.string - 1, e.fret);
    }
    if (e.slide !== undefined) {
      const lo = Math.min(e.slide.fromFret, e.slide.toFret);
      const hi = Math.max(e.slide.fromFret, e.slide.toFret);
      for (let f = lo; f <= hi; f++) if (f !== e.fret) consider(e.string, f);
    }
  }
  return out.sort(byPosition);
}

function upcomingMarkers(
  timeline: Timeline,
  ix: TimelineIndex,
  group: number,
  lead: number,
  next: boolean,
  labels: Labeller,
  out: UpcomingMarker[],
): void {
  for (const i of timeline.groups[group]?.events ?? []) {
    const e = ix.events[i];
    if (e === undefined) continue;
    out.push({
      eventId: e.id,
      string: e.string,
      fret: e.fret,
      ...(e.finger === undefined ? {} : { finger: e.finger }),
      leadTicks: lead,
      next,
      labels: { degree: labels.degree(e.midi), note: labels.note(e.midi) },
    });
  }
}

/**
 * Upcoming notes (03 section 6.2 step 6, FR-13, FR-14). `next`: the first
 * group starting after `tick`. `bar`: that group plus the later groups that
 * start before the end of the bar holding `tick` (`next: false`). With a loop
 * and `a <= tick < b`, when no group starts between `tick` and `b`, the first
 * group at or after `a` is the next group, with `leadTicks` counted through
 * the wrap (`b - tick` plus its distance from `a`); groups at or after `b`
 * are never upcoming.
 */
function upcomingAt(timeline: Timeline, ix: TimelineIndex, tick: Tick, opts: FrameOptions, labels: Labeller): UpcomingMarker[] {
  if (opts.lookahead === "off") return NO_UPCOMING;
  const ticks = ix.groupTicks;
  const loop = opts.loop !== undefined && opts.loop.a < opts.loop.b && opts.loop.a <= tick && tick < opts.loop.b ? opts.loop : undefined;
  const limit = loop?.b ?? Infinity;
  let g = lastAtOrBefore(ticks, tick) + 1;
  let lead = (ticks[g] ?? Infinity) - tick;
  let wrapped = false;
  if (loop !== undefined && (ticks[g] ?? Infinity) >= loop.b) {
    g = firstAtOrAfter(ticks, loop.a);
    wrapped = true;
    lead = loop.b - tick + ((ticks[g] ?? Infinity) - loop.a);
  }
  const at = ticks[g];
  if (at === undefined || at >= limit) return NO_UPCOMING;
  const out: UpcomingMarker[] = [];
  upcomingMarkers(timeline, ix, g, lead, true, labels, out);
  if (opts.lookahead === "bar" && !wrapped) {
    const b = timeline.bars[Math.max(0, lastAtOrBefore(ix.barStarts, tick))];
    const end = Math.min(b?.endTick ?? -Infinity, limit);
    for (let k = g + 1; k < ticks.length && (ticks[k] as number) < end; k++) {
      upcomingMarkers(timeline, ix, k, (ticks[k] as number) - tick, false, labels, out);
    }
  }
  return out;
}

/** The bar fields: engine bar index and 1-based beat; before tick 0 the transport's count-in convention. */
function barAt(timeline: Timeline, ix: TimelineIndex, tick: Tick): FretboardFrame["bar"] {
  const span = timeline.chords.find((c) => c.startTick <= tick && tick < c.endTick);
  const chord = span === undefined ? {} : { chord: clone(span.chord) };
  const first = timeline.bars[0];
  if (first === undefined) return { index: 0, beat: 1 + tick / timeline.ppq, ...chord };
  if (tick < first.startTick) {
    const length = first.endTick - first.startTick;
    const beat = beatTicksOf(first.timeSig, timeline.ppq);
    return { index: Math.floor((tick - first.startTick) / length), beat: (tick - first.startTick) / beat, ...chord };
  }
  const b = timeline.bars[Math.max(0, lastAtOrBefore(ix.barStarts, tick))] ?? first;
  return { index: b.index, beat: 1 + (tick - b.startTick) / beatTicksOf(b.timeSig, timeline.ppq), ...chord };
}

/**
 * The neck at `tick` (03 section 6.2): context, dimmed, suppressed,
 * visiting, active and upcoming markers, the bar and the camera.
 *
 * - Segment: the last lens segment starting at or before `tick` (the first
 *   segment before that; -1 and empty `context` and `title` for an empty
 *   track). `context` is `resolved[segment]` itself, so its identity holds
 *   for every tick of the segment (FR-10). `dimmed` holds the previous
 *   segment's markers with tier `dimmed` for one bar (the length of the bar
 *   holding the segment start) after a change; the copy is built once per
 *   resolved array.
 * - Active: per string, the event with `tick <= t < tick + duration`; an
 *   event re-struck on the same string and fret after a gap under 50 ms (at
 *   the tempo map) is hidden for the 50 ms before the re-strike, unless it
 *   is part of a trill. `progress`, `pitchOffset` (linear on the curve),
 *   bend phase, ghost (`fret + round(target)`, clamped to the neck, labelled
 *   with the target's degree), amount and deflection cap, vibrato phase
 *   (from its start tick at `VIBRATO_RATE_HZ`, through the tempo map),
 *   slide `t`, `linkFrom` for hammer, pull and slide, `trill`.
 * - Labels: degrees and notes as the segment's lens reads them (the
 *   timeline's key, else C major, when the track is empty); `sounding` is the
 *   degree of `midi + round(pitchOffset)`.
 * - `visiting`, `suppressed`, `upcoming`: see the helpers above.
 * - `camera`: the follow camera's window as playback from 0 sees it (see
 *   `viewportFor`); a renderer with another policy uses `viewportFor`.
 *
 * A non-finite `tick` (NaN, +Infinity, -Infinity) is treated as tick 0, so
 * no field of the frame is ever NaN or infinite. Pure and total for any tick; the frame and everything it holds are
 * frozen (`context` is passed through as given: `resolveLens` output is
 * already frozen); inputs are never mutated. Timelines are treated as
 * immutable: per-timeline indexes are cached by identity.
 * @public
 */
export function frameAt(
  timeline: Timeline,
  lensTrack: LensTrack,
  resolved: ResolvedLensTrack,
  rawTick: Tick,
  opts: FrameOptions,
): FretboardFrame {
  const tick = Number.isFinite(rawTick) ? rawTick : 0;
  const ix = indexOf(timeline);
  const segment = segmentAt(lensTrack, tick);
  const seg = lensTrack[segment];
  const context = resolved[segment] ?? NO_MARKERS;
  const labels = seg === undefined ? fallbackLabeller(timeline) : labellerFor(seg.lens);

  let dimmed = NO_MARKERS;
  const previous = resolved[segment - 1];
  if (seg !== undefined && previous !== undefined && previous.length > 0) {
    if (tick >= seg.startTick && tick < seg.startTick + barLengthAt(timeline, ix, seg.startTick)) dimmed = dimmedCopy(previous);
  }

  const pattern = keysOf(context);
  const dimmedKeys = dimmed.length > 0 && previous !== undefined ? keysOf(previous) : undefined;
  const shown = (key: number): boolean => pattern.has(key) || dimmedKeys?.has(key) === true;
  const visiting = seg === undefined ? NO_MARKERS : visitingAt(ix, tick, barLengthAt(timeline, ix, tick), shown, labels);
  const ids = activeAt(ix, tick);
  const frets = timeline.instrument.frets;
  const active: ActiveMarker[] = ids.map((i) => activeMarker(i, tick, ids, ix, frets, labels));
  const visitingKeys = visiting.length > 0 ? keysOf(visiting) : undefined;
  const drawn = (key: number): boolean =>
    pattern.has(key) || dimmedKeys?.has(key) === true || visitingKeys?.has(key) === true;
  const suppressed = suppressedAt(ix, ids, timeline.instrument.tuning.length, drawn);

  return Object.freeze({
    tick,
    seconds: quantise(ix.seconds(tick)),
    segment,
    title: seg?.title ?? "",
    context,
    dimmed,
    suppressed: deepFreeze(suppressed),
    visiting: deepFreeze(visiting),
    active: deepFreeze(active),
    upcoming: deepFreeze(upcomingAt(timeline, ix, tick, opts, labels)),
    bar: deepFreeze(barAt(timeline, ix, tick)),
    camera: deepFreeze(cameraAt(timeline, ix, tick)),
  });
}
