// Per-file pipeline of the corpus soak (WP-35): the same stages as the lens
// golden test (import, compile, hand positions, fingers, key, autoLens,
// resolveLens per segment, frameAt). Never throws; never keeps a name or path.
import { performance } from "node:perf_hooks";
import type { Key, PitchClass, Score, Timeline } from "@gt/contracts";
import { importScore } from "../../packages/importers/src/index.js";
import { frameAt } from "../../packages/lens/src/frame/index.js";
import { autoLens, resolveLens } from "../../packages/lens/src/resolve/index.js";
import { detectKey } from "../../packages/theory/src/index.js";
import { compile, handPositions, inferFingers } from "../../packages/timeline/src/index.js";
import type { FileResult, Stage } from "./aggregate.js";

/** Per-file time budget; past it the file is recorded as a `timeout` failure. */
export const FILE_BUDGET_MS = 10_000;
export const FRAMES_PER_FILE = 20;
const SEMITONES_TO_QUARTER_TONES = 2;

/** Key of a timeline: the file's own, else `detectKey` over duration-weighted pitch classes. */
function keyOf(timeline: Timeline): Key {
  if (timeline.key !== undefined) return timeline.key;
  const pitchClasses: PitchClass[] = [];
  const weights: number[] = [];
  for (const e of timeline.events) {
    if (e.flags.dead) continue;
    pitchClasses.push((((e.midi % 12) + 12) % 12) as PitchClass);
    weights.push(e.duration);
  }
  const found = detectKey({ kind: "pitch-classes", pitchClasses, weights });
  const best = found.ok ? found.value[0] : undefined;
  return best?.key ?? { tonic: { letter: "C", accidental: 0 }, mode: "ionian" };
}

/** Pairs of events on one string whose spans overlap (events are sorted by tick). */
export function countOverlaps(timeline: Timeline): number {
  const endOf = new Map<number, number>();
  let pairs = 0;
  for (const e of timeline.events) {
    const prevEnd = endOf.get(e.string);
    if (prevEnd !== undefined && e.tick < prevEnd) pairs++;
    endOf.set(e.string, Math.max(prevEnd ?? 0, e.tick + e.duration));
  }
  return pairs;
}

/** Peak (quarter tones) of every bend in every track, and how many bends dip below zero. */
export function bendStats(score: Score): { peaks: number[]; dips: number } {
  const peaks: number[] = [];
  let dips = 0;
  for (const track of score.tracks) {
    for (const bar of track.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice) {
          for (const note of beat.notes) {
            const points = note.bend?.points;
            if (points === undefined || points.length === 0) continue;
            let peak = -Infinity;
            let low = Infinity;
            for (const p of points) {
              const qt = p.semitones * SEMITONES_TO_QUARTER_TONES;
              peak = Math.max(peak, Number.isNaN(qt) ? Infinity : qt);
              low = Math.min(low, qt);
            }
            peaks.push(peak);
            if (low < 0) dips++;
          }
        }
      }
    }
  }
  return { peaks, dips };
}

function emptyResult(format: string): FileResult {
  return {
    format,
    parsed: false,
    bendGuard: false,
    bendPeaksQt: [],
    bendDips: 0,
    overlaps: 0,
    frameThrows: 0,
    framesRun: 0,
    ms: 0,
  };
}

/** Runs one file's bytes through the pipeline. `format` is the extension class. */
export function soakFile(bytes: Uint8Array, format: string, maxBytes?: number): FileResult {
  const result = emptyResult(format);
  const start = performance.now();
  const clock = (): number => performance.now();
  const overBudget = (): boolean => performance.now() - start > FILE_BUDGET_MS;
  let stage: Stage | "frames" = "import";
  const timedOut = (s: Stage): FileResult => {
    result.failure = { stage: s, cause: "timeout" };
    return result;
  };
  try {
    const imported = importScore(bytes, {
      filename: `soak.${format}`,
      clock,
      timeBudgetMs: FILE_BUDGET_MS,
      ...(maxBytes === undefined ? {} : { maxBytes }),
    });
    if (!imported.ok) {
      result.failure = { stage: "import", cause: imported.reason };
      return result;
    }
    result.parsed = true;
    const { score, report } = imported.value;
    result.bendGuard = report.issues.some((i) => i.code === "bend-units-rescaled");
    const bends = bendStats(score);
    result.bendPeaksQt = bends.peaks;
    result.bendDips = bends.dips;
    if (overBudget()) return timedOut("import");

    stage = "compile";
    const trackId = report.defaultTrackId;
    if (trackId === null) {
      result.failure = { stage: "compile", cause: "no-playable-track" };
      return result;
    }
    const compiled = compile(score, trackId, { confidence: report.tracks.find((t) => t.id === trackId)?.confidence });
    if (!compiled.ok) {
      result.failure = { stage: "compile", cause: compiled.reason };
      return result;
    }
    const hands = handPositions(compiled.value);
    const timeline = inferFingers({ ...compiled.value, hands }, hands);
    result.overlaps = countOverlaps(timeline);
    const track = autoLens(timeline, keyOf(timeline));
    const resolved = track.map((s) => {
      const r = resolveLens(timeline.instrument, s.lens);
      if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
      return r.value;
    });
    if (overBudget()) return timedOut("compile");

    stage = "frames";
    const end = timeline.endTick;
    for (let i = 0; i < FRAMES_PER_FILE; i++) {
      const tick = Math.floor((i * end) / FRAMES_PER_FILE);
      result.framesRun++;
      try {
        frameAt(timeline, track, resolved, tick, { lookahead: "next" });
      } catch {
        result.frameThrows++;
      }
      if (overBudget()) return timedOut("pipeline");
    }
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    result.exception = { stage, errorClass: e.constructor.name, message: e.message };
    result.failure ??= { stage: stage === "frames" ? "pipeline" : stage, cause: "uncaught-exception" };
  } finally {
    result.ms = performance.now() - start;
  }
  return result;
}
