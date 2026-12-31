/**
 * Reading a PDF into the Library. pdf.js and `@gt/pdftab` run in a worker (`pdfWorker.ts`) the app can stop, and are
 * loaded the first time a PDF is opened, never before, so a page that never sees a PDF pays nothing for them.
 */

import type { Confidence, ImportFailure, ImportIssue, ImportReport } from "@gt/contracts";
import type { PdfTabFailureKind } from "@gt/pdftab";
import { MAX_REPLY_ISSUES } from "../session/host/protocol";
import { createPdfHost, type PdfHost, type PdfHostFailureKind, type PdfRead, type PdfWorkerLike } from "./pdfHost";

export type { PdfRead };

/** A tab that was read. */
export type PdfReadOk = Extract<PdfRead, { alphaTex: string }>;

/**
 * A PDF opens with `%PDF-`: at the very start, or within the first few bytes (a byte order mark or a stray newline).
 * The format allows it up to a kilobyte in, and a file named `.pdf` is given that much; any other name is not
 * taken for a PDF on a mark found anywhere in its first kilobyte, which a score file could easily hold.
 */
export function isPdf(bytes: Uint8Array, fileName: string): boolean {
  const reach = /\.pdf$/iu.test(fileName) ? 1024 : 8;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, reach + 5));
  const at = head.indexOf("%PDF-");
  return at >= 0 && at < reach;
}

/** The failure code a refused PDF is filed under; the words come from the reader. */
export const PDF_FAILURE: Readonly<Record<PdfTabFailureKind | PdfHostFailureKind, ImportFailure>> = {
  pictures: "unsupported-format",
  scan: "unsupported-format",
  unreadable: "corrupt-file",
  "no-tab": "no-tracks",
  "too-big": "too-complex",
  heavy: "too-complex",
  timeout: "import-timeout",
  "no-worker": "unsupported-format",
  unavailable: "unsupported-format",
  cancelled: "unsupported-format",
};

/**
 * A host that reads a PDF's bytes in a worker of its own (pdf.js is loaded there, the first time a PDF is opened,
 * never before). Never throws: a failed start or read comes back as a refusal. A read in progress is canceled by the
 * next one of the same host.
 */
export function createBrowserPdfHost(): PdfHost {
  return createPdfHost({
    createWorker: () => new Worker(new URL("./pdfWorker.ts", import.meta.url), { type: "module" }) as unknown as PdfWorkerLike,
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as number),
  });
}

/** Every issue the PDF reader raises starts with this, so a screen can show the rest as the heading of the issue. */
export const PDF_NOTE_PREFIX = "PDF: ";

/** Guessed bars listed at most this many times (the report is for a person to read). */
const MAX_BAR_ISSUES = 200;

const note = (severity: ImportIssue["severity"], text: string, bar?: number): ImportIssue => ({
  severity,
  // No code of the contract is the PDF's own: this one is the nearest, and the prefix says what the issue is.
  code: "bar-underfilled",
  ...(bar === undefined ? {} : { where: { bar } }),
  message: `${PDF_NOTE_PREFIX}${text}`,
});

/** What the reader could not be sure of, as issues of an import report. */
export function pdfIssues(read: PdfReadOk): ImportIssue[] {
  const { report } = read;
  const issues: ImportIssue[] = [];
  if (report.reader === "text") {
    issues.push(note("warn", "This is a typed tab, which has no rhythm. The notes are spaced as they sit on the page, so the tab scrolls at a steady pace, without sound."));
  } else if (report.rhythmGuessed) {
    issues.push(note("warn", "The rhythm of this PDF could not be read. The notes are spaced as they sit on the page, so the tab scrolls at a steady pace, without sound."));
  } else {
    for (const bar of report.guessedBars.slice(0, MAX_BAR_ISSUES)) {
      issues.push(note("warn", "The rhythm of this bar did not add up, so its notes are spaced by where they sit on the page.", bar - 1));
    }
  }
  for (const text of report.skipped) issues.push(note("warn", text));
  if (!report.tuningRead) issues.push(note("info", "The PDF does not say its tuning, so standard tuning is assumed."));
  issues.push(note("info", "This was read from the drawing of the tab in a PDF. Check it against the page."));
  return issues;
}

/** The import report of the alphaTex the reader made, told what it is: a PDF, read with the reader's doubts. */
export function pdfReport(report: ImportReport, read: PdfReadOk): ImportReport {
  const { reader, rhythmGuessed, guessedBars, bars } = read.report;
  const guessed = bars === 0 ? 0 : guessedBars.length / bars;
  const mine = {
    sequence: reader === "vector" ? 0.85 : 0.7,
    // Below the clock's floor, the player lets the notes go by without sounding them.
    timing: rhythmGuessed ? 0.3 : 0.85 - 0.3 * guessed,
    articulation: reader === "vector" ? 0.7 : 0.4,
  };
  // The reader is no surer than it says: the importer read the alphaTex as if it had been typed note by note.
  const doubt = (c: Confidence): Confidence => ({
    sequence: Math.min(c.sequence, mine.sequence),
    timing: Math.min(c.timing, mine.timing),
    articulation: Math.min(c.articulation, mine.articulation),
  });
  // A stored report with more issues than this is not read back, and its song would be gone: the reader's own notes stay, the importer's give way.
  const own = pdfIssues(read).slice(0, MAX_REPLY_ISSUES);
  const issues = [...report.issues.slice(0, MAX_REPLY_ISSUES - own.length), ...own];
  return { ...report, format: "pdf", tracks: report.tracks.map((t) => ({ ...t, confidence: doubt(t.confidence) })), confidence: doubt(report.confidence), issues };
}
