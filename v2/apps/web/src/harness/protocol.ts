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

/**
 * Why a track could not be prepared: the file's typed failure codes do not apply once it imported.
 * `reload-needed` is the host's own: the worker that held the imported file is gone.
 */
export type PrepareFailure = "prepare-failed" | "reload-needed";

/** Largest file the harness reads (mirrors DEFAULT_MAX_BYTES in packages/importers/src/import.ts). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Longest failure detail shown or announced, characters. */
export const DETAIL_MAX_CHARS = 300;
/** Longest file or track name shown or announced, characters. */
export const NAME_MAX_CHARS = 120;
/** Most tracks and issues a worker reply may carry (the importer's own caps). */
export const MAX_REPLY_TRACKS = 64;
export const MAX_REPLY_ISSUES = 1000;

/** Text safe to show: control and format (bidi) characters removed, clipped to `max` characters with an ellipsis. */
export function clipText(text: string, max: number): string {
  throw new Error(`not implemented: clipText(${text.length} chars, ${max})`);
}

/**
 * The reply as a checked copy (types and shapes verified, tracks and issues
 * bounded, strings clipped), or `undefined` when it is not a well-formed reply.
 */
export function validateReply(data: unknown): WorkerReply | undefined {
  throw new Error(`not implemented: validateReply(${typeof data})`);
}
