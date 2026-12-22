/**
 * From a score to something the player takes: compile, hand positions,
 * inferred fingers, key, and the patterns for the neck (the Play pipeline of
 * apps/cli). The import worker uses it for files, the page for what it
 * generates itself.
 */

import type { Key, Lens, LensTrack, PitchClass, ResolvedLensTrack, Result, Score, Timeline } from "@gt/contracts";
import { autoLens, lensTitle, resolveLens } from "@gt/lens";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers } from "@gt/timeline";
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

/** Makes a track of a score ready to play, in the given key or the one the music is in, under one lens, patterns that follow it, or the lens track `track` makes of the timeline. */
export function preparePiece(
  score: Score,
  trackId: string,
  options: { key?: Key; lens?: Lens; track?: (timeline: Timeline) => LensTrack } = {},
): Result<PreparedPiece, string> {
  const compiled = compile(score, trackId);
  if (!compiled.ok) return { ok: false, reason: `compile failed: ${compiled.reason}` };
  const hands = handPositions(compiled.value);
  const timeline = inferFingers({ ...compiled.value, hands }, hands);
  const key = options.key ?? keyOf(timeline);
  const lenses =
    options.track !== undefined
      ? resolveTrack(timeline, options.track(timeline))
      : options.lens === undefined
        ? followingLenses(timeline, key)
        : singleLens(timeline, options.lens, false);
  return lenses.ok ? { ok: true, value: { timeline, ...lenses.value, key } } : lenses;
}
