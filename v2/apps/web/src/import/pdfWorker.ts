/**
 * The PDF worker: runs pdf.js and the reader (`@gt/pdftab`) off the page, so a hostile PDF can only cost its own worker.
 * The host (`pdfHost.ts`) starts a fresh one per file and terminates it on the time limit, on cancel, and when another
 * file replaces the read. Terminating it ends pdf.js's own worker too (a worker's workers go with it).
 *
 * pdf.js parses in a worker of its own, started here on purpose and from the app's own origin (the page's policy allows
 * no other). It is never allowed to fall back to parsing in this thread: a worker that cannot start is a plain refusal.
 * No code is made from the file (`isEvalSupported` off, no WebAssembly), and the reader stops itself at its limits.
 *
 * No `webworker` lib reference: apps/web typechecks with the DOM lib, so the few worker globals used are declared locally.
 */

import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { readPdfSong, type PdfJsModule } from "@gt/pdftab";
import { workerFailure, type PdfRead, type PdfWorkerReply, type PdfWorkerRequest } from "./pdfHost";

interface WorkerScope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: PdfWorkerReply): void;
}
const scope = self as unknown as WorkerScope;

/** pdf.js's worker failed; `started` says whether it had come up (its first message arrived) before it did. */
class WorkerFailed extends Error {
  constructor(readonly started: boolean) {
    super("the pdf.js worker failed");
  }
}

const NO_WORKER = "GuitarTutor could not start the reader for PDFs in this browser.";

async function read(request: PdfWorkerRequest): Promise<PdfRead> {
  let port: Worker | undefined;
  try {
    const started = new Worker(workerUrl, { type: "module" });
    port = started;
    // Its first message is pdf.js's own "ready": from then on an error is the reader stopping, before it the network.
    let up = false;
    started.addEventListener("message", () => (up = true), { once: true });
    const stopped = new Promise<never>((_, reject) => started.addEventListener("error", () => reject(new WorkerFailed(up))));
    // An explicit worker, from a port: pdf.js uses nothing else, so it cannot fall back to this thread.
    const worker = pdfjs.PDFWorker.create({ port: started });
    return await Promise.race([
      readPdfSong(request.bytes, pdfjs as unknown as PdfJsModule, { title: request.title, documentOptions: { worker }, now: () => performance.now(), timeLimitMs: request.timeLimitMs }),
      stopped,
    ]);
  } catch (error) {
    if (error instanceof WorkerFailed) return workerFailure(error.started);
    return port === undefined
      ? { ok: false, kind: "no-worker", message: NO_WORKER }
      : { ok: false, kind: "unreadable", message: "This PDF could not be opened. It may be damaged or locked." };
  } finally {
    port?.terminate();
  }
}

scope.onmessage = (event) => {
  const request = event.data as PdfWorkerRequest;
  read(request)
    .then((result) => scope.postMessage({ type: "result", result }))
    .catch(() => scope.postMessage({ type: "result", result: workerFailure(true) }));
};

// Its code has arrived and run: a failure from here on is the PDF's, not the network's.
scope.postMessage({ type: "ready" });
