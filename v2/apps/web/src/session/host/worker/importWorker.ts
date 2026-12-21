/**
 * The import worker (WP-44): runs `importScore` and the per-track preparation
 * off the UI thread so a hostile file can only cost its own worker. The host
 * (`../importHost.ts`) starts a fresh worker per file and terminates it after
 * 10 s; nothing here is trusted to finish.
 *
 * No `webworker` lib reference: apps/web typechecks with the DOM lib, so the
 * few worker globals used are declared locally.
 */

import type { ImportFailure, Key, PitchClass, ResolvedLensTrack, Score, Timeline } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { autoLens, resolveLens } from "@gt/lens";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers } from "@gt/timeline";
import type { PreparedPiece, WorkerReply, WorkerRequest } from "../protocol";

interface WorkerScope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: WorkerReply): void;
}
const scope = self as unknown as WorkerScope;

/** The imported score, kept for later track changes. */
let score: Score | undefined;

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

/** The Play pipeline of apps/cli: compile, hand positions, inferred fingers, key, autoLens, resolveLens. */
function prepare(trackId: string): PreparedPiece {
  if (score === undefined) throw new Error("no file imported");
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`compile failed: ${compiled.reason}`);
  const hands = handPositions(compiled.value);
  const timeline = inferFingers({ ...compiled.value, hands }, hands);
  const key = keyOf(timeline);
  const track = autoLens(timeline, key);
  const resolved: ResolvedLensTrack = track.map((segment) => {
    const r = resolveLens(timeline.instrument, segment.lens);
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    return r.value;
  });
  return { timeline, track, resolved, key };
}

function handle(request: WorkerRequest): WorkerReply {
  const start = performance.now();
  const ms = (): number => performance.now() - start;
  if (request.type === "import") {
    score = undefined;
    const imported = importScore(request.bytes, { filename: request.filename, clock: () => performance.now() });
    if (!imported.ok) return { id: request.id, type: "import", ok: false, reason: imported.reason, detail: imported.reason, ms: ms() };
    score = imported.value.score;
    return { id: request.id, type: "import", ok: true, report: imported.value.report, ms: ms() };
  }
  try {
    return { id: request.id, type: "prepare", ok: true, prepared: prepare(request.trackId), ms: ms() };
  } catch (error) {
    return { id: request.id, type: "prepare", ok: false, reason: "prepare-failed", detail: error instanceof Error ? error.message : String(error), ms: ms() };
  }
}

scope.onmessage = (event) => {
  const request = event.data as WorkerRequest;
  try {
    scope.postMessage(handle(request));
  } catch (error) {
    // importScore returns typed failures; anything thrown is the worker's own trouble.
    const reason: ImportFailure = "too-complex";
    const detail = `the import worker failed: ${error instanceof Error ? error.message : String(error)}`;
    scope.postMessage(
      request.type === "import"
        ? { id: request.id, type: "import", ok: false, reason, detail, ms: 0 }
        : { id: request.id, type: "prepare", ok: false, reason: "prepare-failed", detail, ms: 0 },
    );
  }
};
