/**
 * The PDF host: reads a PDF in a dedicated Web Worker that the app can stop. The worker runs pdf.js and the reader
 * (`pdfWorker.ts`); this side owns it the way the import host owns the import worker: one fresh worker per file, a
 * wall-clock kill, and a worker that is slow, dies or answers wrongly is a refused PDF, never a crash. A new read, a
 * cancel terminates the worker that is reading, so reads never pile up and nothing keeps running for a
 * file that was replaced or canceled.
 *
 * Nothing here loads pdf.js: the worker does, and only when a PDF is opened. Nothing here throws to the caller.
 */

import type { PdfSongResult, PdfTabFailureKind } from "@gt/pdftab";
import { sheetOf } from "./sheet";

/** Why a read failed that the reader itself did not say: the host's own reasons. */
export type PdfHostFailureKind = "cancelled" | "no-worker" | "unavailable";

/** What the reader makes of a PDF. */
export type PdfRead = PdfSongResult | { ok: false; kind: PdfHostFailureKind; message: string };

/** How long a read may take, ms: the worker is terminated after it (the reader stops itself a little sooner). */
export const PDF_TIMEOUT_MS = 30_000;

/** What the worker is sent. */
export interface PdfWorkerRequest {
  type: "read";
  bytes: Uint8Array;
  title: string;
  /** How long the reader may run before it stops itself, ms. */
  timeLimitMs: number;
}

/** What the worker says: that it has loaded (its code arrived), then the result of the read. */
export type PdfWorkerReply = { type: "ready" } | { type: "result"; result: PdfRead };

/** The part of a `Worker` the host uses. */
export interface PdfWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
}

export interface PdfHostDeps {
  createWorker(): PdfWorkerLike;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PdfHost {
  /** Starts a fresh worker for the PDF; cancels whatever was reading. Never rejects. */
  read(bytes: Uint8Array, title: string): Promise<PdfRead>;
  /** Terminates the worker that is reading and resolves its read as `cancelled`. */
  cancel(): void;
}

const WORDS = {
  timeout: "Reading this PDF took too long, so GuitarTutor stopped.",
  cancelled: "The read was canceled.",
  "no-worker": "GuitarTutor could not start the reader for PDFs in this browser.",
  unavailable: "The PDF reader could not be loaded. Check your connection and try again.",
  stopped: "This PDF could not be read: its reader stopped. The file may be damaged or too large.",
  wrong: "This PDF could not be read: the reader gave an answer GuitarTutor could not use.",
} as const;

const refused = (kind: PdfTabFailureKind | PdfHostFailureKind, message: string): PdfRead => ({ ok: false, kind, message });

/** What a worker that failed is called: before pdf.js's worker has started its code did not arrive (the network); after, it stopped. */
export function workerFailure(started: boolean): PdfRead {
  return started ? refused("unreadable", WORDS.stopped) : refused("unavailable", WORDS.unavailable);
}

const ALPHATEX_MAX = 4_000_000;
const TEXT_MAX = 300;
const LIST_MAX = 5000;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

const KINDS: ReadonlySet<string> = new Set<PdfTabFailureKind | PdfHostFailureKind>(["pictures", "scan", "unreadable", "no-tab", "too-big", "heavy", "timeout", "no-worker", "unavailable", "cancelled"]);
const MESSAGE_MAX = 300;

/** The reader's answer if it is what a reader says, else nothing: the worker is not trusted to be well formed. */
function validResult(value: unknown): PdfRead | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const r = value as Record<string, unknown>;
  if (r.ok === true && r.sheet !== undefined) {
    const sheet = sheetOf(r.sheet);
    return sheet === undefined ? undefined : { ok: true, sheet };
  }
  if (r.ok === true) {
    const { alphaTex, title, artist, report } = r;
    if (typeof alphaTex !== "string" || alphaTex.length > ALPHATEX_MAX || typeof title !== "string" || typeof artist !== "string" || typeof report !== "object" || report === null) return undefined;
    const q = report as Record<string, unknown>;
    const { guessedBars, skipped } = q;
    if (!Array.isArray(guessedBars) || guessedBars.length > LIST_MAX || !guessedBars.every(isCount)) return undefined;
    if (!Array.isArray(skipped) || skipped.length > LIST_MAX || !skipped.every((t) => typeof t === "string")) return undefined;
    if (q.reader !== "vector" && q.reader !== "text") return undefined;
    if (!isCount(q.pages) || !isCount(q.bars) || !isCount(q.notes)) return undefined;
    if (!isBool(q.rhythmGuessed) || !isBool(q.tempoRead) || !isBool(q.tuningRead)) return undefined;
    return {
      ok: true,
      alphaTex,
      title: title.slice(0, TEXT_MAX),
      artist: artist.slice(0, TEXT_MAX),
      report: {
        reader: q.reader,
        pages: q.pages,
        bars: q.bars,
        notes: q.notes,
        guessedBars: [...guessedBars] as number[],
        rhythmGuessed: q.rhythmGuessed,
        tempoRead: q.tempoRead,
        tuningRead: q.tuningRead,
        skipped: (skipped as string[]).map((t) => t.slice(0, TEXT_MAX)),
      },
    };
  }
  if (r.ok === false && typeof r.kind === "string" && KINDS.has(r.kind) && typeof r.message === "string") {
    return refused(r.kind as PdfTabFailureKind, r.message.slice(0, MESSAGE_MAX));
  }
  return undefined;
}

export function createPdfHost(deps: PdfHostDeps): PdfHost {
  /** The read in progress: how to end it, once. */
  let current: { end(result: PdfRead): void } | undefined;

  function read(bytes: Uint8Array, title: string): Promise<PdfRead> {
    // One read at a time: the one before is stopped, not waited for.
    current?.end(refused("cancelled", WORDS.cancelled));
    return new Promise<PdfRead>((resolve) => {
      let worker: PdfWorkerLike;
      try {
        worker = deps.createWorker();
      } catch {
        resolve(refused("no-worker", WORDS["no-worker"]));
        return;
      }
      let done = false;
      let loaded = false;
      let timer: unknown = undefined;
      const me = {
        end(result: PdfRead): void {
          if (done) return;
          done = true;
          if (timer !== undefined) deps.clearTimeout(timer);
          worker.onmessage = null;
          worker.onerror = null;
          worker.onmessageerror = null;
          try {
            worker.terminate();
          } catch {
            // a worker that cannot be stopped is gone already
          }
          if (current === me) current = undefined;
          resolve(result);
        },
      };
      current = me;
      worker.onmessage = (event): void => {
        if (done) return;
        const data = event.data as Partial<PdfWorkerReply> | null;
        if (typeof data === "object" && data !== null && data.type === "ready") {
          loaded = true;
          return;
        }
        const result = typeof data === "object" && data !== null && data.type === "result" ? validResult(data.result) : undefined;
        me.end(result ?? refused("unreadable", WORDS.wrong));
      };
      // A worker that fails before it has said it is loaded never got its code: that is the network. After, it died.
      const died = (): void => me.end(workerFailure(loaded));
      worker.onerror = died;
      worker.onmessageerror = (): void => me.end(refused("unreadable", WORDS.wrong));
      timer = deps.setTimeout(() => me.end(refused("timeout", WORDS.timeout)), PDF_TIMEOUT_MS);
      try {
        const request: PdfWorkerRequest = { type: "read", bytes, title, timeLimitMs: PDF_TIMEOUT_MS - 5_000 };
        // The worker takes the bytes for good: it gets a copy, the page keeps its own.
        const copy = bytes.slice();
        worker.postMessage({ ...request, bytes: copy }, [copy.buffer]);
      } catch {
        me.end(refused("unreadable", WORDS.stopped));
      }
    });
  }

  return { read, cancel: () => current?.end(refused("cancelled", WORDS.cancelled)) };
}
