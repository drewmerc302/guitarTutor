/**
 * Reading a PDF into the Library. pdf.js and `@gt/pdftab` are loaded the first time a PDF is opened, never before, so a
 * page that never sees a PDF pays nothing for them. pdf.js runs its parsing in its own worker, served from the app's own
 * origin (the page's policy allows no other), with no code built from the file (`isEvalSupported` off, no WebAssembly).
 */

import type { Confidence, ImportFailure, ImportIssue, ImportReport } from "@gt/contracts";
import type { PdfJsModule, PdfTabFailureKind, PdfTabResult } from "@gt/pdftab";

/** What the reader makes of a PDF. */
export type PdfRead = PdfTabResult;

/** A successful read. */
export type PdfReadOk = Extract<PdfRead, { ok: true }>;

/** A PDF opens with `%PDF-`, within the first kilobyte by the format's own rule. */
export function isPdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

/** How long reading a PDF may take, ms. */
export const PDF_TIMEOUT_MS = 30_000;

/** The failure code a refused PDF is filed under; the words come from the reader. */
export const PDF_FAILURE: Readonly<Record<PdfTabFailureKind, ImportFailure>> = {
  pictures: "unsupported-format",
  scan: "unsupported-format",
  unreadable: "corrupt-file",
  "no-tab": "no-tracks",
  "too-big": "too-complex",
};

interface Loaded {
  pdfjs: PdfJsModule;
  readPdfTab: typeof import("@gt/pdftab").readPdfTab;
}

let loading: Promise<Loaded> | undefined;

/** Loads pdf.js and the reader once. A failed load is tried again the next time. */
function load(): Promise<Loaded> {
  loading ??= (async (): Promise<Loaded> => {
    const [pdfjs, tab, worker] = await Promise.all([import("pdfjs-dist"), import("@gt/pdftab"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return { pdfjs: pdfjs as unknown as PdfJsModule, readPdfTab: tab.readPdfTab };
  })().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** Reads a PDF's bytes. Never throws: a failed load or read comes back as a refusal. */
export async function readPdf(bytes: Uint8Array, title: string): Promise<PdfRead> {
  try {
    const { pdfjs, readPdfTab } = await load();
    return await readPdfTab(bytes, pdfjs, { title });
  } catch {
    return { ok: false, kind: "unreadable", message: "This PDF could not be read. Check your connection and try again." };
  }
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
    issues.push(note("warn", "This is a typed tab, which has no rhythm. The notes are spaced as they sit on the page, so you will step through them one at a time."));
  } else if (report.rhythmGuessed) {
    issues.push(note("warn", "The rhythm of this PDF could not be read. The notes are spaced as they sit on the page, so you will step through them one at a time."));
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
    // Below the clock's floor, the player steps through the notes instead of running a clock.
    timing: rhythmGuessed ? 0.3 : 0.85 - 0.3 * guessed,
    articulation: reader === "vector" ? 0.7 : 0.4,
  };
  // The reader is no surer than it says: the importer read the alphaTex as if it had been typed note by note.
  const doubt = (c: Confidence): Confidence => ({
    sequence: Math.min(c.sequence, mine.sequence),
    timing: Math.min(c.timing, mine.timing),
    articulation: Math.min(c.articulation, mine.articulation),
  });
  return { ...report, format: "pdf", tracks: report.tracks.map((t) => ({ ...t, confidence: doubt(t.confidence) })), confidence: doubt(report.confidence), issues: [...report.issues, ...pdfIssues(read)] };
}
