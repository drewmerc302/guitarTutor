/**
 * PDF tab reader: a guitar tab PDF's bytes in, alphaTex and a report out (a chord sheet comes out as its words and chords). The alphaTex goes to the importer like any
 * other file, so the player, the import report and the Library need no path of their own for it.
 *
 * Readers, in order: a tab drawn with fret numbers as text (Guitar Pro exports and other engravers like them: notes,
 * rhythm from stems and beams, techniques, tuning and tempo), and tabs typed as text (notes and techniques, no rhythm:
 * the report says every bar is a guess). A PDF made of pictures, and a scan, are refused with a plain reason.
 *
 * pdf.js is handed in, so this package carries no copy of it and the app loads it only when a PDF is opened.
 * @packageDocumentation
 */

import { convertPages, failure, type ConvertOptions, type PdfTabResult } from "./convert";
import { Budget, Refusal, type PdfTabLimits } from "./limits";
import type { PageData } from "./page";
import { readPages, type PdfJsModule } from "./pdfjs";
import { readSheet, type ChordSheet } from "./sheet";

export { DEFAULT_LIMITS, DEFAULT_TIME_LIMIT_MS, MAX_BARS, MAX_FRET } from "./limits";
export type { PdfTabLimits } from "./limits";
export type { PdfTabFailureKind, PdfTabReader, PdfTabReport, PdfTabResult } from "./convert";
export { MAX_PAGES } from "./pdfjs";
export { MAX_SHEET_CHORDS, MAX_SHEET_LINES } from "./sheet";
export type { ChordSheet, SheetChord, SheetLine, SheetSection } from "./sheet";
export type { PdfJsDocument, PdfJsModule, PdfJsPage } from "./pdfjs";

/** Options for `readPdfTab`. */
export interface ReadPdfTabOptions {
  /** Extra options for pdf.js's `getDocument` (the app sets none of its own that matter; tests point it at font files). */
  documentOptions?: Record<string, unknown>;
  /** The title to use when the PDF says none it can be trusted for (usually the file's name without its extension). */
  title?: string;
  /** What a file may cost before it is refused as too heavy (each is a count; the defaults suit any real tab). */
  limits?: Partial<PdfTabLimits>;
  /** A clock, in ms. With one, a read that runs past `timeLimitMs` stops where it is (checked inside the loops). The package reads no clock of its own. */
  now?: () => number;
  /** How long a read may take when `now` is given, ms. */
  timeLimitMs?: number;
}

/**
 * Reads a PDF's bytes into alphaTex. Never throws: a PDF that cannot be opened comes back as a failure.
 * @param pdfjs - the pdf.js module (`import("pdfjs-dist")`), loaded by the caller
 */
export async function readPdfTab(bytes: Uint8Array, pdfjs: PdfJsModule, options: ReadPdfTabOptions = {}): Promise<PdfTabResult> {
  return readWith(bytes, pdfjs, options, convertPages);
}

/** What a PDF of a song holds: a tab, or the words with the chords over them. */
export type PdfSongResult = PdfTabResult | { ok: true; sheet: ChordSheet };

/**
 * Reads a PDF as whichever it is, a tab or a chord sheet. A sheet often has a line or two of tab in it and a tab some
 * chord names over it, so a file called "... chords" is taken at its word, and any other is a sheet only when there is
 * no tab to be read in it, or no more than a riff typed among the words of the song. Never throws.
 */
export async function readPdfSong(bytes: Uint8Array, pdfjs: PdfJsModule, options: ReadPdfTabOptions = {}): Promise<PdfSongResult> {
  return readWith<PdfSongResult>(bytes, pdfjs, options, (pages, how) => {
    const named = /\bchords?\b/i.test(options.title ?? "");
    const first = named ? readSheet(pages, options.title, how.budget) : null;
    if (first !== null) return { ok: true, sheet: first };
    const tab = convertPages(pages, how);
    if (named || (tab.ok && tab.report.reader !== "text")) return tab;
    const sheet = readSheet(pages, options.title, how.budget);
    return sheet === null || (tab.ok && sungLines(sheet) < tab.report.bars * SUNG_PER_BAR) ? tab : { ok: true, sheet };
  });
}

/** Lines of words with chords over them for each bar of typed tab that make a page a chord sheet with a riff in it. */
const SUNG_PER_BAR = 4;

const sungLines = (sheet: ChordSheet): number => sheet.sections.reduce((n, s) => n + s.lines.filter((l) => l.words !== "" && l.chords.length > 0).length, 0);

/** Reads the pages and makes something of them, within the budget; what cannot be read comes back as a failure. */
async function readWith<T>(bytes: Uint8Array, pdfjs: PdfJsModule, options: ReadPdfTabOptions, make: (pages: readonly PageData[], how: ConvertOptions) => T): Promise<T | PdfTabResult> {
  const budget = new Budget(options.limits, options.now, options.timeLimitMs);
  let read: Awaited<ReturnType<typeof readPages>>;
  try {
    read = await readPages(pdfjs, bytes, options.documentOptions, budget);
  } catch (error) {
    return failure(error instanceof Refusal ? error.kind : "unreadable");
  }
  try {
    return make(read.pages, { total: read.total, budget, ...(options.title === undefined ? {} : { title: options.title }) });
  } catch (error) {
    return failure(error instanceof Refusal ? error.kind : "unreadable");
  }
}
