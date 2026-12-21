/**
 * The import worker (WP-44): runs `importScore` and the per-track preparation
 * off the UI thread so a hostile file can only cost its own worker. The host
 * (`../importHost.ts`) starts a fresh worker per file and terminates it after
 * 10 s; nothing here is trusted to finish.
 *
 * No `webworker` lib reference: apps/web typechecks with the DOM lib, so the
 * few worker globals used are declared locally.
 */

import type { ImportFailure, Score } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { preparePiece } from "../../piece";
import type { PreparedPiece, WorkerReply, WorkerRequest } from "../protocol";

interface WorkerScope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: WorkerReply): void;
}
const scope = self as unknown as WorkerScope;

/** The imported score, kept for later track changes. */
let score: Score | undefined;

function prepare(trackId: string): PreparedPiece {
  if (score === undefined) throw new Error("no file imported");
  const prepared = preparePiece(score, trackId);
  if (!prepared.ok) throw new Error(prepared.reason);
  return prepared.value;
}

function handle(request: WorkerRequest): WorkerReply {
  const start = performance.now();
  const ms = (): number => performance.now() - start;
  if (request.type === "import") {
    score = undefined;
    const imported = importScore(request.bytes, { filename: request.filename, clock: () => performance.now() });
    if (!imported.ok) return { id: request.id, type: "import", ok: false, reason: imported.reason, detail: imported.reason, ms: ms() };
    score = imported.value.score;
    const { title, artist } = score;
    return { id: request.id, type: "import", ok: true, report: imported.value.report, title, ...(artist === undefined ? {} : { artist }), ms: ms() };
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
