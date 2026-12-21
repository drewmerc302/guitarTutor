/**
 * The import host (WP-44): runs untrusted files in a dedicated Web Worker and
 * treats a worker that is slow, dies or fails as a normal failed import, never
 * as a crash (ImportOptions TSDoc, ledger J37).
 *
 * One fresh worker per file. The worker runs one request at a time (the
 * import, then a prepare per track), and every request has a wall-clock kill:
 * its {@link IMPORT_TIMEOUT_MS} starts when the worker begins it, not when it
 * was asked for, so a request that waited behind another is not charged for
 * the wait. A prepare asked for while the worker is busy waits in the host; a
 * newer prepare replaces the waiting one, which resolves `cancelled` and is
 * never sent (the running one cannot be stopped inside the worker, so it
 * resolves `cancelled` and runs on to its reply or its kill). On the kill the
 * worker is terminated and the request fails with `import-timeout`. An
 * `error` or `messageerror` event (at any time, not only during a request), a
 * `postMessage` that throws, a reply that is not well formed, or a worker that
 * cannot be created is `too-complex` ("worker died"). Browsers send no event
 * when a worker closes itself or is killed for memory without raising an
 * error, so that case is reported at the kill as `import-timeout`. A worker
 * that failed or was refused the file is terminated: it can never be used, and
 * a later prepare says the file must be reloaded. Messages from a terminated
 * worker, or for a request that is no longer current, are ignored. A new file,
 * `cancel` or `dispose` terminates the worker and resolves what is pending as
 * `cancelled`. Nothing here throws to the caller.
 */

import type { ImportFailure, ImportReport } from "@gt/contracts";
import { DETAIL_MAX_CHARS, clipText, validateReply } from "./protocol";
import type { PrepareFailure, PreparedPiece, WorkerReply, WorkerRequest } from "./protocol";

/** Wall-clock limit of one worker request, ms (the owner's limit, ledger J37). */
export const IMPORT_TIMEOUT_MS = 10_000;

/** What a prepare says when the worker that held the imported file is gone. */
export const RELOAD_DETAIL = "the file must be reloaded: the worker that held it is gone";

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
  | { ok: true; report: ImportReport; title?: string; artist?: string; ms: number }
  | { ok: false; reason: ImportFailure | "cancelled"; detail: string; ms: number };

/** What `prepare` resolves to. `reload-needed`: the worker is gone, the file must be loaded again. */
export type PrepareOutcome =
  | { ok: true; prepared: PreparedPiece; ms: number }
  | { ok: false; reason: ImportFailure | PrepareFailure | "cancelled"; detail: string; ms: number };

export interface ImportHost {
  /** Starts a fresh worker for the file; cancels whatever was pending. */
  importFile(bytes: Uint8Array, filename: string): Promise<ImportOutcome>;
  /**
   * Prepares a track of the imported file in the same worker. A prepare made
   * while another runs waits for it (and replaces an earlier one that waits);
   * the one it replaces resolves `cancelled`.
   */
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

type Failure = { ok: false; reason: ImportFailure | PrepareFailure | "cancelled"; detail: string; ms: number };

/** A request: running in the worker, or waiting for it. */
interface Job {
  id: number;
  kind: "import" | "prepare";
  request: WorkerRequest;
  transfer: Transferable[] | undefined;
  /** When it was asked for, for the `ms` of a failure. */
  asked: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  settled: boolean;
  /** Resolves the caller's promise, once. */
  settle(outcome: Failure | WorkerReply): void;
}

const WRONG_REPLY = "the import worker died: it answered with the wrong kind of reply";

/** The caller's outcome for an import job: a failure as it is, or the (validated) reply. */
function toImportOutcome(outcome: Failure | WorkerReply): ImportOutcome {
  if (!("type" in outcome)) return outcome as ImportOutcome; // an import job is never failed with a prepare reason
  if (outcome.type !== "import") return { ok: false, reason: "too-complex", detail: WRONG_REPLY, ms: outcome.ms };
  const { title, artist } = outcome.ok ? outcome : {};
  return outcome.ok
    ? { ok: true, report: outcome.report, ...(title === undefined ? {} : { title }), ...(artist === undefined ? {} : { artist }), ms: outcome.ms }
    : { ok: false, reason: outcome.reason, detail: outcome.detail, ms: outcome.ms };
}

/** The caller's outcome for a prepare job. */
function toPrepareOutcome(outcome: Failure | WorkerReply): PrepareOutcome {
  if (!("type" in outcome)) return outcome;
  if (outcome.type !== "prepare") return { ok: false, reason: "too-complex", detail: WRONG_REPLY, ms: outcome.ms };
  return outcome.ok
    ? { ok: true, prepared: outcome.prepared, ms: outcome.ms }
    : { ok: false, reason: outcome.reason, detail: outcome.detail, ms: outcome.ms };
}

export function createImportHost(deps: ImportHostDeps): ImportHost {
  const now = deps.now ?? ((): number => performance.now());
  let worker: WorkerLike | undefined;
  /** The request the worker is busy with; its kill timer runs. It may already be settled (abandoned). */
  let running: Job | undefined;
  /** The prepare that waits for the worker. */
  let queued: Job | undefined;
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

  function settle(job: Job, outcome: Failure | WorkerReply): void {
    if (job.settled) return;
    job.settled = true;
    job.settle(outcome);
  }

  function fail(job: Job, reason: Failure["reason"], detail: string): void {
    settle(job, { ok: false, reason, detail, ms: now() - job.asked });
  }

  /** What waits cannot be sent any more: the worker is gone. */
  function failQueued(): void {
    const q = queued;
    queued = undefined;
    if (q !== undefined) fail(q, "reload-needed", RELOAD_DETAIL);
  }

  /** Ends the running request (if any) with a failure and kills the worker; what waits fails too. */
  function lose(w: WorkerLike, reason: ImportFailure, detail: string): void {
    const job = running;
    running = undefined;
    if (job !== undefined) {
      clearTimeout(job.timer);
      fail(job, reason, detail);
    }
    kill(w);
    failQueued();
  }

  function died(w: WorkerLike, what: string): void {
    if (worker !== w) return; // an old worker's event
    lose(w, "too-complex", `the import worker died: ${clipText(what, DETAIL_MAX_CHARS)}`);
  }

  /** Sends a job to the worker and starts its kill clock. */
  function post(w: WorkerLike, job: Job): void {
    running = job;
    job.timer = setTimeout(() => {
      if (running !== job || worker !== w) return;
      lose(w, "import-timeout", `the worker did not answer within ${IMPORT_TIMEOUT_MS / 1000} s and was terminated`);
    }, IMPORT_TIMEOUT_MS);
    try {
      w.postMessage(job.request, job.transfer);
    } catch (error) {
      died(w, error instanceof Error ? error.message : String(error));
    }
  }

  /** The worker has answered: the next waiting prepare goes out. */
  function next(w: WorkerLike): void {
    const q = queued;
    queued = undefined;
    if (q !== undefined) post(w, q);
  }

  function onMessage(w: WorkerLike, data: unknown): void {
    if (worker !== w) return; // a message of a terminated worker
    const reply = validateReply(data);
    if (reply === undefined) {
      died(w, "it sent a reply that is not well formed");
      return;
    }
    const job = running;
    if (job === undefined || reply.id !== job.id) return; // late or foreign
    if (reply.type !== job.kind) {
      died(w, "it answered a request with the wrong kind of reply");
      return;
    }
    clearTimeout(job.timer);
    running = undefined;
    if (job.kind === "import" && !reply.ok) {
      // A refused file leaves nothing to prepare: free the worker and its parse heap now.
      kill(w);
      settle(job, reply);
      failQueued();
      return;
    }
    settle(job, reply);
    next(w);
  }

  function end(): void {
    const r = running;
    const q = queued;
    running = undefined;
    queued = undefined;
    if (r !== undefined) {
      clearTimeout(r.timer);
      fail(r, "cancelled", "cancelled");
    }
    if (q !== undefined) fail(q, "cancelled", "cancelled");
    if (worker !== undefined) kill(worker);
  }

  return {
    importFile(bytes, filename) {
      end();
      return new Promise<ImportOutcome>((resolve) => {
        const id = nextId++;
        const job: Job = {
          id,
          kind: "import",
          request: { id, type: "import", bytes, filename },
          transfer: [bytes.buffer],
          asked: now(),
          timer: undefined,
          settled: false,
          settle: (outcome) => resolve(toImportOutcome(outcome)),
        };
        let w: WorkerLike;
        try {
          w = deps.createWorker();
        } catch (error) {
          fail(job, "too-complex", `the import worker died: it could not be started (${clipText(error instanceof Error ? error.message : String(error), DETAIL_MAX_CHARS)})`);
          return;
        }
        worker = w;
        // Handlers live as long as the worker: an idle worker that dies is noticed too.
        w.onmessage = (event) => onMessage(w, event.data);
        w.onerror = (event) => died(w, String((event as { message?: unknown } | null)?.message ?? "error event"));
        w.onmessageerror = () => died(w, "a message could not be read");
        post(w, job);
      });
    },

    prepare(trackId) {
      return new Promise<PrepareOutcome>((resolve) => {
        const id = nextId++;
        const job: Job = {
          id,
          kind: "prepare",
          request: { id, type: "prepare", trackId },
          transfer: undefined,
          asked: now(),
          timer: undefined,
          settled: false,
          settle: (outcome) => resolve(toPrepareOutcome(outcome)),
        };
        const w = worker;
        if (w === undefined) {
          fail(job, "reload-needed", RELOAD_DETAIL);
          return;
        }
        // The newer prepare replaces the waiting one; the running one cannot be stopped, so its caller
        // is told `cancelled` and the worker runs it on to its reply (or the kill) before the next goes out.
        if (queued !== undefined) fail(queued, "cancelled", "cancelled");
        queued = undefined;
        if (running === undefined) post(w, job);
        else {
          fail(running, "cancelled", "cancelled");
          queued = job;
        }
      });
    },

    cancel: end,
    dispose: end,
  };
}
