import type {
  FretboardFrame,
  Instrument,
  Key,
  LensTrack,
  PitchClass,
  ResolvedLensTrack,
  Timeline,
} from "@gt/contracts";
import { makeInstrument, TUNINGS } from "@gt/fretboard";
import { importScore } from "@gt/importers";
import { autoLens, frameAt, resolveLens } from "@gt/lens";
import { loadFixture } from "@gt/testkit";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers } from "@gt/timeline";

/** Everything the view-model builders need for one fixture piece. */
export interface Piece {
  name: string;
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
  key: Key;
}

function keyOf(timeline: Timeline, given: Key | undefined): Key {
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
  const best = found.ok ? found.value[0] : undefined;
  return best === undefined ? { tonic: { letter: "C", accidental: 0 }, mode: "ionian" } : best.key;
}

/**
 * The Play pipeline on a fixture: import, compile, hand positions, fingers,
 * key, `autoLens`, `resolveLens` per segment.
 */
export function prepare(name: string): Piece {
  const fixture = loadFixture(name);
  const imported = importScore(new TextEncoder().encode(fixture.source), { filename: `${name}.atex` });
  if (!imported.ok) throw new Error(`import failed: ${imported.reason}`);
  const score = imported.value.score;
  const trackId = score.tracks[fixture.meta.track]?.id ?? imported.value.report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error("no track");
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`compile failed: ${compiled.reason}`);
  const hands = handPositions(compiled.value);
  const timeline = inferFingers({ ...compiled.value, hands }, hands);
  const key = keyOf(timeline, fixture.meta.key);
  const track = autoLens(timeline, key);
  const resolved = track.map((s) => {
    const r = resolveLens(timeline.instrument, s.lens);
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    return r.value;
  });
  return { name, timeline, track, resolved, key };
}

/** The frame of a piece at a tick, with lookahead `next`. */
export function frameOf(piece: Piece, tick: number): FretboardFrame {
  return frameAt(piece.timeline, piece.track, piece.resolved, tick, { lookahead: "next" });
}

/** Six-string standard tuning, 24 frets, no capo. */
export function std(): Instrument {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 24);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}

/** True when `text` contains a decimal number such as `1.5` or `0,5`. */
export function hasDecimal(text: string): boolean {
  return /\d[.,]\d/.test(text);
}

/** Close enough for unit-box geometry. */
export const EPS = 1e-9;
