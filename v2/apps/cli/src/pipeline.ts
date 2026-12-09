import type {
  Key,
  LensTrack,
  PitchClass,
  ResolvedLensTrack,
  Timeline,
} from "@gt/contracts";
import { importScore } from "@gt/importers";
import { autoLens, resolveLens } from "@gt/lens";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers } from "@gt/timeline";

/** A failure the CLI reports on stderr and exits 1 for. */
export class CliError extends Error {}

/** Everything `frameAt` needs for one piece (the golden pipeline). */
export interface Prepared {
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
  key: Key;
}

/** Imports bytes; throws {@link CliError} naming the typed failure. */
export function importBytes(bytes: Uint8Array, filename: string) {
  const imported = importScore(bytes, { filename });
  if (!imported.ok) throw new CliError(`import failed: ${imported.reason}`);
  return imported.value;
}

/** Compiles one track with hand positions and inferred fingers. */
export function compileTrack(score: Parameters<typeof compile>[0], trackId: string): Timeline {
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new CliError(`compile failed: ${compiled.reason}`);
  const hands = handPositions(compiled.value);
  return inferFingers({ ...compiled.value, hands }, hands);
}

/**
 * Key of a timeline: the given key, else the file's key signature, else
 * `detectKey` over the pitch classes weighted by duration (best candidate).
 */
export function keyOf(timeline: Timeline, given: Key | undefined): Key {
  if (given !== undefined) return given;
  if (timeline.key !== undefined) return timeline.key;
  const pitchClasses: PitchClass[] = [];
  const weights: number[] = [];
  for (const e of timeline.events) {
    if (e.flags.dead) continue;
    pitchClasses.push((e.midi % 12) as PitchClass);
    weights.push(e.duration);
  }
  const found = detectKey({ kind: "pitch-classes", pitchClasses, weights });
  if (!found.ok) return { tonic: { letter: "C", accidental: 0 }, mode: "ionian" };
  const best = found.value[0];
  if (best === undefined) throw new CliError("detectKey returned no candidate");
  return best.key;
}

/**
 * The Play pipeline the golden frames are taken with: import, compile of the
 * track (index `trackIndex`, else the report's default), hand positions,
 * inferred fingers, key, `autoLens`, `resolveLens` per segment.
 */
export function prepare(bytes: Uint8Array, filename: string, trackIndex: number | undefined, key: Key | undefined): Prepared {
  const { score, report } = importBytes(bytes, filename);
  const trackId = trackIndex === undefined ? report.defaultTrackId : score.tracks[trackIndex]?.id;
  if (trackId === null || trackId === undefined) {
    throw new CliError(trackIndex === undefined ? "no playable track in the file" : `no track ${trackIndex} (the file has ${score.tracks.length})`);
  }
  const timeline = compileTrack(score, trackId);
  const k = keyOf(timeline, key);
  const track = autoLens(timeline, k);
  const resolved: ResolvedLensTrack = track.map((s) => {
    const r = resolveLens(timeline.instrument, s.lens);
    if (!r.ok) throw new CliError(`resolveLens failed: ${r.reason}`);
    return r.value;
  });
  return { timeline, track, resolved, key: k };
}

/** The golden serialisation: 2-space JSON plus a final newline. */
export function serialise(frame: unknown): string {
  return `${JSON.stringify(frame, null, 2)}\n`;
}
