/**
 * The import host (WP-44): runs untrusted files in a dedicated Web Worker and
 * treats a worker that is slow, dies or fails as a normal failed import, never
 * as a crash (ImportOptions TSDoc, ledger J37).
 *
 * One fresh worker per file. Every request (the import, then a prepare per
 * track) has a wall-clock kill: after {@link IMPORT_TIMEOUT_MS} the worker is
 * terminated and the request fails with `import-timeout`. An `error` or
 * `messageerror` event, a `postMessage` that throws, or a worker that cannot be
 * created is `too-complex` ("worker died"). Browsers send no event when a
 * worker closes itself or is killed for memory without raising an error, so
 * that case is reported at the kill as `import-timeout`. Messages from a
 * terminated worker, or for a request that is no longer current, are ignored.
 * A new file, `cancel` or `dispose` terminates the worker and resolves the
 * pending request as `cancelled`. Nothing here throws to the caller.
 */

import type { ImportFailure, ImportReport } from "@gt/contracts";
import type { PrepareFailure, PreparedPiece, WorkerReply, WorkerRequest } from "./protocol";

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

/** What `importFile` resolves to. `cancelled` means a newer file (or `cancel`) replaced this one. */
export type ImportOutcome =
  | { ok: true; report: ImportReport; ms: number }
  | { ok: false; reason: ImportFailure | "cancelled"; detail: string; ms: number };

/** What `prepare` resolves to. */
export type PrepareOutcome =
  | { ok: true; prepared: PreparedPiece; ms: number }
  | { ok: false; reason: ImportFailure | PrepareFailure | "cancelled"; detail: string; ms: number };

export interface ImportHost {
  /** Starts a fresh worker for the file; cancels whatever was pending. */
  importFile(bytes: Uint8Array, filename: string): Promise<ImportOutcome>;
  /** Prepares a track of the imported file in the same worker; cancels a pending prepare. */
  prepare(trackId: string): Promise<PrepareOutcome>;
  /** Terminates the worker and resolves what is pending as cancelled. */
  cancel(): void;
  /** Same as `cancel`; the host stays usable. */
  dispose(): void;
}

export interface ImportHostDeps {
  createWorker(): WorkerLike;
  /** Milliseconds clock for the `ms` of a failure (default `performance.now`). */
  now?: () => number;
}

type Settle = (outcome: { ok: false; reason: ImportFailure | PrepareFailure | "cancelled"; detail: string; ms: number } | WorkerReply) => void;

interface Pending {
  id: number;
  worker: WorkerLike;
  timer: ReturnType<typeof setTimeout>;
  started: number;
  settle: Settle;
}

export function createImportHost(deps: ImportHostDeps): ImportHost {
  const now = deps.now ?? ((): number => performance.now());
  let worker: WorkerLike | undefined;
  let pending: Pending | undefined;
  let nextId = 1;

  function kill(w: WorkerLike): void {
    w.onmessage = null;
    w.onerror = null;
    w.onmessageerror = null;
    try {
      w.terminate();
    } catch {
      // a worker that cannot be terminated is already gone
    }
    if (worker === w) worker = undefined;
  }

  /** Ends the pending request with a failure, optionally killing its worker. */
  function fail(p: Pending, reason: ImportFailure | PrepareFailure | "cancelled", detail: string, killWorker: boolean): void {
    if (pending !== p) return;
    pending = undefined;
    clearTimeout(p.timer);
    if (killWorker) kill(p.worker);
    p.settle({ ok: false, reason, detail, ms: now() - p.started });
  }

  function dead(p: Pending, what: string): void {
    fail(p, "too-complex", `the import worker died: ${what}`, true);
  }

  /** Posts a request to `w` and returns the pending record's promise. */
  function send<T>(w: WorkerLike, build: (id: number) => WorkerRequest, transfer: Transferable[] | undefined, pick: (reply: WorkerReply) => T | undefined): Promise<T> {
    return new Promise<T>((resolve) => {
      const id = nextId++;
      const p: Pending = {
        id,
        worker: w,
        started: now(),
        timer: setTimeout(() => fail(p, "import-timeout", `the worker did not answer within ${IMPORT_TIMEOUT_MS / 1000} s and was terminated`, true), IMPORT_TIMEOUT_MS),
        settle: (outcome) => resolve((("type" in outcome ? pick(outcome) : outcome) ?? outcome) as T),
      };
      pending = p;
      w.onmessage = (event) => {
        const data = event.data as Partial<WorkerReply> | null;
        if (worker !== w || pending !== p || data === null || typeof data !== "object" || data.id !== p.id) return; // late or foreign
        pending = undefined;
        clearTimeout(p.timer);
        p.settle(data as WorkerReply);
      };
      w.onerror = (event) => dead(p, String((event as { message?: unknown } | null)?.message ?? "error event"));
      w.onmessageerror = () => dead(p, "a message could not be read");
      try {
        w.postMessage(build(id), transfer);
      } catch (error) {
        dead(p, error instanceof Error ? error.message : String(error));
      }
    });
  }

  function cancelPending(): void {
    if (pending !== undefined) fail(pending, "cancelled", "cancelled", false);
  }

  function end(): void {
    cancelPending();
    if (worker !== undefined) kill(worker);
  }

  return {
    importFile(bytes, filename) {
      end();
      let w: WorkerLike;
      try {
        w = deps.createWorker();
      } catch (error) {
        return Promise.resolve({ ok: false, reason: "too-complex", detail: `the import worker died: it could not be started (${error instanceof Error ? error.message : String(error)})`, ms: 0 });
      }
      worker = w;
      return send<ImportOutcome>(
        w,
        (id) => ({ id, type: "import", bytes, filename }),
        [bytes.buffer],
        (reply) => {
          if (reply.type !== "import") return undefined;
          return reply.ok ? { ok: true, report: reply.report, ms: reply.ms } : { ok: false, reason: reply.reason, detail: reply.detail, ms: reply.ms };
        },
      );
    },
    prepare(trackId) {
      cancelPending();
      const w = worker;
      if (w === undefined) return Promise.resolve({ ok: false, reason: "prepare-failed", detail: "no file is loaded in a live worker", ms: 0 });
      return send<PrepareOutcome>(
        w,
        (id) => ({ id, type: "prepare", trackId }),
        undefined,
        (reply) => {
          if (reply.type !== "prepare") return undefined;
          return reply.ok ? { ok: true, prepared: reply.prepared, ms: reply.ms } : { ok: false, reason: reply.reason, detail: reply.detail, ms: reply.ms };
        },
      );
    },
    cancel: end,
    dispose: end,
  };
}
