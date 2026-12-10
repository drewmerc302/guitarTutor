/**
 * The import host (stub): see the implementation commit.
 */

import type { ImportFailure, ImportReport } from "@gt/contracts";
import type { PrepareFailure, PreparedPiece } from "./protocol";

/** Wall-clock limit of one worker request, ms (the owner's limit, ledger J37). */
export const IMPORT_TIMEOUT_MS = 10_000;

/** The part of a `Worker` the host uses. */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
}

export type ImportOutcome =
  | { ok: true; report: ImportReport; ms: number }
  | { ok: false; reason: ImportFailure | "cancelled"; detail: string; ms: number };

export type PrepareOutcome =
  | { ok: true; prepared: PreparedPiece; ms: number }
  | { ok: false; reason: ImportFailure | PrepareFailure | "cancelled"; detail: string; ms: number };

export interface ImportHost {
  importFile(bytes: Uint8Array, filename: string): Promise<ImportOutcome>;
  prepare(trackId: string): Promise<PrepareOutcome>;
  cancel(): void;
  dispose(): void;
}

export interface ImportHostDeps {
  createWorker(): WorkerLike;
  now?: () => number;
}

export function createImportHost(deps: ImportHostDeps): ImportHost {
  void deps;
  throw new Error("createImportHost: not implemented");
}
