/**
 * From a score to something the player takes: compile, hand positions,
 * inferred fingers, key, and the patterns for the neck (the Play pipeline of
 * apps/cli). The import worker uses it for files, the page for what it
 * generates itself.
 */

import type { Key, Lens, LensTrack, PitchClass, ResolvedLensTrack, Result, Score, Timeline, Voicing } from "@gt/contracts";
import { autoLens, lensTitle, resolveLens } from "@gt/lens";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers, songBand } from "@gt/timeline";
import { inHand } from "./fingers";
import type { PreparedPiece } from "./host/protocol";

/** A lens track with its markers, one list per segment. */
export interface Lenses {
  track: LensTrack;
  resolved: ResolvedLensTrack;
}

/** Key of a timeline: the file's key signature, else `detectKey` over its pitch classes weighted by duration. */
function keyOf(timeline: Timeline): Key {
  if (timeline.key !== undefined) return timeline.key;
  const pitchClasses: PitchClass[] = [];
  const weights: number[] = [];
  for (const e of timeline.events) {
    if (e.flags.dead) continue;
    pitchClasses.push((e.midi % 12) as PitchClass);
    weights.push(e.duration);
  }
  const found = detectKey({ kind: "pitch-classes", pitchClasses, weights });
  const best = found.ok ? found.value[0] : undefined;
  return best === undefined ? { tonic: { letter: "C", accidental: 0 }, mode: "ionian" } : best.key;
}

function resolveTrack(timeline: Timeline, track: LensTrack): Result<Lenses, string> {
  const resolved: ResolvedLensTrack = [];
  for (const segment of track) {
    const r = resolveLens(timeline.instrument, segment.lens);
    if (!r.ok) return { ok: false, reason: `resolveLens failed: ${r.reason}` };
    resolved.push(r.value);
  }
  return { ok: true, value: { track, resolved } };
}

/** The patterns that follow the music in a key. */
export const followingLenses = (timeline: Timeline, key: Key): Result<Lenses, string> => resolveTrack(timeline, autoLens(timeline, key));

/** One lens for the whole piece. */
export const singleLens = (timeline: Timeline, lens: Lens, pinned: boolean): Result<Lenses, string> =>
  resolveTrack(timeline, [{ startTick: 0, endTick: timeline.endTick, lens, title: lensTitle(lens, timeline.instrument), pinned }]);

/** Fewer notes struck together than this are played from where the hand is, as a run of notes is. */
const CHORD_NOTES = 3;

/**
 * Chords in the fingers of their shape, as the chord boxes have them, and not one finger to a fret. A chord that is picked
 * is one shape: the notes after it in its bar belong to it for as long as one hand can hold them all. Fingers that came
 * with the file, and bent notes, are left as they are.
 */
export function inChords(timeline: Timeline): Timeline {
  const strings = timeline.instrument.tuning.length;
  const events = [...timeline.events];
  let shape = null as { bar: number; frets: ReadonlyMap<number, number>; notes: readonly number[] } | null;
  const settle = (): void => {
    if (shape === null) return;
    const fingers = fingersFor(strings, shape.frets);
    for (const i of shape.notes) {
      const e = events[i];
      const finger = fingers?.[(e?.string ?? 0) - 1];
      if (e !== undefined && finger != null) events[i] = { ...e, finger, fingerConfidence: 1 };
    }
    shape = null;
  };
  for (const { events: notes, bar } of timeline.groups) {
    const struck = notes.flatMap((i) => events[i] ?? []);
    const free = struck.every((e) => e.fingerSource === "inferred" && e.pitch === undefined);
    const held: ReadonlyMap<number, number> = shape?.bar === bar ? shape.frets : new Map();
    const frets = new Map([...held, ...struck.map((e) => [e.string, e.fret] as const)]);
    const fits = free && struck.every((e) => (held.get(e.string) ?? e.fret) === e.fret) && fingersFor(strings, frets) !== null;
    if (fits && shape?.bar === bar) {
      shape = { bar, frets, notes: [...shape.notes, ...notes] };
      continue;
    }
    settle();
    if (free && struck.length >= CHORD_NOTES) shape = { bar, frets: new Map(struck.map((e) => [e.string, e.fret])), notes };
  }
  settle();
  return { ...timeline, events };
}

/** The widest a hand is asked to reach, in frets from the lowest to the highest. */
const REACH = 3;

/** The finger on each string, the first string first; `null` when one hand cannot hold it. */
function fingersFor(strings: number, held: ReadonlyMap<number, number>): Voicing["fingers"] | null {
  const frets = Array.from({ length: strings }, (_, i) => held.get(i + 1) ?? null);
  const pressed = frets.filter((f): f is number => f !== null && f > 0);
  if (Math.max(...pressed) - Math.min(...pressed) > REACH) return null;
  return inHand({ frets, fingers: frets.map(() => null), barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated", difficulty: 0 })?.fingers ?? null;
}

/** Makes a track of a score ready to play, in the given key or the one the music is in, under one lens, patterns that follow it, or the lens track `track` makes of the timeline. */
export function preparePiece(
  score: Score,
  trackId: string,
  options: { key?: Key; lens?: Lens; track?: (timeline: Timeline) => LensTrack } = {},
): Result<PreparedPiece, string> {
  const compiled = compile(score, trackId);
  if (!compiled.ok) return { ok: false, reason: `compile failed: ${compiled.reason}` };
  const hands = handPositions(compiled.value);
  const timeline = inChords(inferFingers({ ...compiled.value, hands }, hands));
  const key = options.key ?? keyOf(timeline);
  const lenses =
    options.track !== undefined
      ? resolveTrack(timeline, options.track(timeline))
      : options.lens === undefined
        ? followingLenses(timeline, key)
        : singleLens(timeline, options.lens, false);
  if (!lenses.ok) return lenses;
  const others = songBand(score, trackId);
  return { ok: true, value: { timeline, ...lenses.value, key, ...(others === undefined ? {} : { others }) } };
}
