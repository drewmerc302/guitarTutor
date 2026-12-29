/**
 * A reader turns the bytes of a file into what can be played. It has a worker of its own, its own PDF read, and
 * knows which file its worker holds, so that the file being imported, the song being opened and the demo piece
 * are read side by side and never end each other's work. Within one reader the newest file wins.
 */

import { importVM } from "@gt/viewmodels";
import type { ChordSheet } from "@gt/pdftab";
import { PDF_FAILURE, isPdf, pdfReport } from "../import/pdf";
import { SHEET_REPORT } from "../import/sheet";
import { refuse } from "./core";
import type { ReaderHosts } from "./deps";
import type { ImportOutcome } from "./host/importHost";
import type { PreparedPiece } from "./host/protocol";
import type { Outcome } from "./types";

type Refused = Extract<Outcome, { ok: false }>;

/** What is said to whoever asked for a file that another one, or a cancel, has taken the place of. */
export const REPLACED = refuse("replaced", "Another file was opened instead.");

/** What reading a file comes to; `words` is the reader's own sentence for a refusal, and `sheet` a chord sheet, which has no track to prepare. */
export type FileRead = ImportOutcome & { words?: string; sheet?: ChordSheet };

export interface Reader {
  /** Reads a file; what this reader was still doing is stopped. */
  read(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<FileRead>;
  /** Prepares a track, reading the file again when the worker no longer has it. */
  prepare(bytes: Uint8Array<ArrayBuffer>, fileName: string, trackId: string): Promise<{ ok: true; piece: PreparedPiece } | Refused>;
  /** Stops whatever runs; its worker is terminated. */
  cancel(): void;
  /** The end of the reader's work: no worker stays alive. */
  dispose(): void;
}

/** `now` is a milliseconds clock, for how long a read took. */
export function createReader(hosts: ReaderHosts, now: () => number): Reader {
  const { score, pdf } = hosts;
  /** A PDF is being read in its worker. */
  let pdfReads = 0;
  /** The file the import worker holds right now. */
  let held: Uint8Array | undefined;
  /** Counts the reads and cancels: a read that is no longer the newest goes no further. */
  let newest = 0;

  function stop(): void {
    newest++;
    held = undefined;
    if (pdfReads > 0) pdf.cancel();
  }

  function cancel(): void {
    stop();
    score.cancel();
  }

  const overtaken = (started: number): FileRead => ({ ok: false, reason: "cancelled", detail: "cancelled", ms: now() - started });

  async function read(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<FileRead> {
    cancel();
    const mine = newest;
    if (isPdf(bytes, fileName)) return readPdfFile(bytes, fileName);
    // The worker takes the bytes it is given for good: it gets a copy.
    const r = await score.importFile(new Uint8Array(bytes), fileName);
    if (mine !== newest) return overtaken(now());
    if (r.ok) held = bytes;
    return r;
  }

  /**
   * A PDF: the PDF reader makes alphaTex of the drawing of its tab, the import worker imports that like any file, and
   * the report is told what it came from and what the PDF reader was unsure of. The PDF itself is what the Library keeps.
   */
  async function readPdfFile(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<FileRead> {
    const mine = newest;
    const started = now();
    const title = fileName.replace(/\.[^.]*$/u, "");
    // The read runs in a worker that is stopped on its time limit, on cancel and when another file replaces it.
    pdfReads++;
    const tab = await pdf.read(bytes, title).finally(() => pdfReads--);
    // A tab read for a file that was replaced must not reach the import worker, where it would end the newer one.
    if (mine !== newest) return overtaken(started);
    if (!tab.ok && tab.kind === "cancelled") return { ok: false, reason: "cancelled", detail: tab.message, ms: now() - started };
    if (!tab.ok) return { ok: false, reason: PDF_FAILURE[tab.kind], detail: tab.message, ms: now() - started, words: tab.message };
    if ("sheet" in tab) {
      const { title: name, artist } = tab.sheet;
      return { ok: true, report: SHEET_REPORT, ...(name === "" ? {} : { title: name }), ...(artist === "" ? {} : { artist }), ms: now() - started, sheet: tab.sheet };
    }
    const r = await score.importFile(new TextEncoder().encode(tab.alphaTex), `${title}.atex`);
    if (mine !== newest) return overtaken(started);
    if (!r.ok) return r;
    held = bytes;
    return { ...r, report: pdfReport(r.report, tab) };
  }

  async function prepare(bytes: Uint8Array<ArrayBuffer>, fileName: string, trackId: string): Promise<{ ok: true; piece: PreparedPiece } | Refused> {
    let r = held === bytes ? await score.prepare(trackId) : undefined;
    if (r === undefined || (!r.ok && r.reason === "reload-needed")) {
      const again = await read(bytes, fileName);
      if (!again.ok) return again.reason === "cancelled" ? REPLACED : refuse(again.reason, again.words ?? importVM({ status: "failed", failure: again.reason, report: null, selectedTrackId: null }).message ?? "");
      r = await score.prepare(trackId);
    }
    if (r.ok) return { ok: true, piece: r.prepared };
    if (r.reason === "cancelled") return REPLACED;
    return refuse(r.reason, r.reason === "import-timeout" ? "This track took too long to prepare." : "This track could not be prepared for playing. Try another one.");
  }

  return {
    read,
    prepare,
    cancel,
    dispose() {
      stop();
      score.dispose();
    },
  };
}
