import type {
  Fretted,
  HandPosition,
  Key,
  Lens,
  LensSegment,
  LensTrack,
  Position,
  PositionSystem,
  ScaleId,
  Timeline,
} from "@gt/contracts";
import { positionContaining, positions } from "@gt/fretboard";
import { SCALES } from "@gt/theory";
import { clone, deepFreeze } from "./shared.js";
import { lensTitle } from "./title.js";

/** The chosen pattern of one span. */
interface Choice {
  system: PositionSystem;
  id: string;
  scale: ScaleId;
  covered: number;
  /** Octave shift of the chosen copy (12 frets each); 0 for the unshifted pattern. */
  octave: number;
}

/** A pattern may be played an octave up or down; each candidate is also tried at those shifts. */
const OCTAVE_SHIFTS: readonly number[] = [0, 1, -1];

/** A candidate pattern with the octave shift it was built with. */
interface Candidate {
  position: Position;
  octave: number;
}

/**
 * The positions of `system` for the key, each also shifted by an octave
 * (`id` unchanged), ordered by position then shift so a tie goes to the
 * lowest-numbered pattern, unshifted first.
 */
function candidates(timeline: Timeline, key: Key, scale: ScaleId, system: PositionSystem): Candidate[] {
  const found = positions(timeline.instrument, key.tonic, scale, system);
  if (!found.ok) return [];
  const frets = timeline.instrument.frets;
  const out: Candidate[] = [];
  for (const p of found.value) {
    for (const octave of OCTAVE_SHIFTS) {
      const notes = p.notes
        .map((n): Fretted => ({ string: n.string, fret: n.fret + 12 * octave }))
        .filter((n) => n.fret >= 0 && n.fret <= frets);
      if (octave === 0 || notes.length > 0) out.push({ position: { ...p, notes }, octave });
    }
  }
  return out;
}

function pick(
  list: readonly Candidate[],
  notes: readonly Fretted[],
  system: PositionSystem,
  scale: ScaleId,
  inUse: Choice | undefined,
): Choice | undefined {
  const preferId = inUse?.system === system ? inUse.id : undefined;
  const match = positionContaining(
    list.map((c) => c.position),
    notes,
    preferId === undefined ? {} : { preferId },
  );
  if (!match.ok) return undefined;
  const octave = list[match.value.index]?.octave ?? 0;
  return { system, id: match.value.position.id, scale, covered: match.value.covered, octave };
}

/**
 * The fretted notes of each span, in event order. Span `i` is `[from, to)` with
 * `from` = 0 for the first span, else hand `i`'s start, and `to` = the next
 * hand's start (Infinity for the last). The first span is tested directly; the
 * rest are disjoint and ordered, so each event is placed by a binary search over
 * their starts (O(events x log hands)); a per-span filter over every event was
 * quadratic on dense files. If those starts are not ordered (a NaN start), the
 * per-span filter is used as before.
 */
function notesBySpan(timeline: Timeline, hands: readonly Pick<HandPosition, "startTick">[]): Fretted[][] {
  const from = hands.map((h, i) => (i === 0 ? 0 : h.startTick));
  const to = hands.map((_, i) => hands[i + 1]?.startTick ?? Infinity);
  const inSpan = (tick: number, i: number): boolean => tick >= (from[i] as number) && tick < (to[i] as number);
  const fretted = timeline.events.filter((e) => e.fret > 0 && e.via !== "tap");
  const spans: Fretted[][] = hands.map(() => []);
  const rest = from.slice(1);
  const ordered = rest.every((s, i) => !Number.isNaN(s) && (i === 0 || (rest[i - 1] as number) <= s));
  if (!ordered) {
    return spans.map((_, i) => fretted.filter((e) => inSpan(e.tick, i)).map((e): Fretted => ({ string: e.string, fret: e.fret })));
  }
  for (const e of fretted) {
    let found = -1;
    if (inSpan(e.tick, 0)) {
      found = 0;
    } else {
      // The last later span whose start is at or before the tick.
      let lo = 1;
      let hi = from.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((from[mid] as number) <= e.tick) {
          found = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      // The same test the per-span filter applied (it also rejects NaN and Infinity ticks).
      if (found > 0 && !inSpan(e.tick, found)) found = -1;
    }
    if (found >= 0) spans[found]?.push({ string: e.string, fret: e.fret });
  }
  return spans;
}

/** The pentatonic that sits in the key: minor when the mode has a minor third, else major. */
function pentatonicOf(key: Key): ScaleId {
  return SCALES[key.mode].intervals.includes(3) ? "minor-pentatonic" : "major-pentatonic";
}

/**
 * The automatic lens track (02 section 5.3 item 3): one segment per hand
 * position, with the pattern of the key's scale that covers the most of that
 * span's fretted notes.
 *
 * - Candidates: the five boxes of the key's pentatonic (`minor-pentatonic`
 *   when the mode has a minor third, else `major-pentatonic`), each also tried
 *   an octave up and down (a lick at fret 17 maps to the box one octave up; the
 *   segment's `position.id` is still the box id and `position.octave` is 1 or
 *   -1; the field is omitted for an unshifted pattern). When no box holds every
 *   note of the span, the CAGED positions of the key's own mode are tried too
 *   and win only by covering strictly more.
 * - Ties go to the pattern already in use (the previous segment's), else to
 *   the lowest-numbered box.
 * - "Fretted" is a note above fret 0 that is not tapped. Notes outside the
 *   chosen pattern are the frame's `visiting` notes, not this module's.
 * - Segments are contiguous: the first starts at 0, boundaries are the hand
 *   positions' start ticks, the last ends at `timeline.endTick`. A hand
 *   position with no fretted notes extends the segment before it (or, if it is
 *   the first, the one after). A timeline with no hand positions is treated as
 *   one span; one with no fretted notes has an empty track.
 * - Lenses use `degreesRelativeTo: "key"`, `labels: "degree"`, `colorBy:
 *   "role"`, `ghosts: false`, and are not pinned. Titles come from
 *   `lensTitle` for the timeline's instrument.
 *
 * A key mode that is not an own key of the theory's scale table (for example
 * `constructor`) yields an empty track instead of throwing.
 *
 * The key is the caller's: from the file's key signature, else `detectKey`
 * over the timeline's pitch classes (02 section 5.3 item 4). Inputs are never
 * mutated; the result is deeply frozen.
 * @public
 */
export function autoLens(timeline: Timeline, key: Key): LensTrack {
  if (!Object.hasOwn(SCALES, key.mode)) return [];
  const hands: readonly Pick<HandPosition, "startTick">[] =
    timeline.hands.length === 0
      ? [{ startTick: 0 }]
      : [...timeline.hands].sort((x, y) => x.startTick - y.startTick);
  const pentatonic = pentatonicOf(key);
  const boxes = candidates(timeline, key, pentatonic, "box");
  const caged = candidates(timeline, key, key.mode, "caged");

  const spans = notesBySpan(timeline, hands);
  const kept: { startTick: number; lens: Lens }[] = [];
  let inUse: Choice | undefined;
  hands.forEach((h, i) => {
    const notes = spans[i] ?? [];
    if (notes.length === 0) return;
    const box = pick(boxes, notes, "box", pentatonic, inUse);
    const fallback = box !== undefined && box.covered === notes.length ? undefined : pick(caged, notes, "caged", key.mode, inUse);
    const choice = fallback !== undefined && (box === undefined || fallback.covered > box.covered) ? fallback : box;
    if (choice === undefined) return;
    inUse = choice;
    const lens: Lens = {
      key: clone(key),
      scale: choice.scale,
      position: {
        system: choice.system,
        id: choice.id,
        ...(choice.octave === 0 ? {} : { octave: choice.octave }),
      },
      degreesRelativeTo: "key",
      labels: "degree",
      colorBy: "role",
      ghosts: false,
    };
    kept.push({ startTick: h.startTick, lens });
  });

  const track: LensSegment[] = kept.map((k, i) => ({
    startTick: i === 0 ? 0 : k.startTick,
    endTick: kept[i + 1]?.startTick ?? timeline.endTick,
    lens: k.lens,
    title: lensTitle(k.lens, timeline.instrument),
    pinned: false,
  }));
  return deepFreeze(track);
}
