/**
 * Messages between the import host (main thread) and the import worker.
 * Everything crosses by structured clone; the file bytes are transferred.
 */

import type { ImportFailure, ImportReport, Key, LensTrack, ResolvedLensTrack, Timeline } from "@gt/contracts";

/** One track made ready to play: what `createRuntime` takes, plus the key. */
export interface PreparedPiece {
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
  key: Key;
}

/** A request to the worker. `id` is echoed in the reply. */
export type WorkerRequest =
  | { id: number; type: "import"; bytes: Uint8Array; filename: string }
  | { id: number; type: "prepare"; trackId: string };

/** The worker's reply. */
export type WorkerReply =
  | { id: number; type: "import"; ok: true; report: ImportReport; ms: number }
  | { id: number; type: "import"; ok: false; reason: ImportFailure; detail: string; ms: number }
  | { id: number; type: "prepare"; ok: true; prepared: PreparedPiece; ms: number }
  | { id: number; type: "prepare"; ok: false; reason: PrepareFailure; detail: string; ms: number };

/** Why a track could not be prepared: the file's typed failure codes do not apply once it imported. */
export type PrepareFailure = "prepare-failed";
