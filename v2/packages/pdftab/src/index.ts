/**
 * PDF tab reader: a guitar tab PDF's bytes in, alphaTex and a report out. The alphaTex goes to the importer like any
 * other file, so the player, the import report and the Library need no path of their own for it.
 *
 * Readers, in order: a tab drawn with fret numbers as text (Guitar Pro exports and other engravers like them: notes,
 * rhythm from stems and beams, techniques, tuning and tempo), and tabs typed as text (notes and techniques, no rhythm:
 * the report says every bar is a guess). A PDF made of pictures, and a scan, are refused with a plain reason.
 *
 * pdf.js is handed in, so this package carries no copy of it and the app loads it only when a PDF is opened.
 * @packageDocumentation
 */

import { convertPages, failure, type PdfTabResult } from "./convert";
import { readPages, type PdfJsModule } from "./pdfjs";

export { MAX_BARS } from "./convert";
export type { PdfTabFailureKind, PdfTabReader, PdfTabReport, PdfTabResult } from "./convert";
export { MAX_PAGES } from "./pdfjs";
export type { PdfJsDocument, PdfJsModule, PdfJsPage } from "./pdfjs";

/** Options for `readPdfTab`. */
export interface ReadPdfTabOptions {
  /** Extra options for pdf.js's `getDocument` (the app sets none of its own that matter; tests point it at font files). */
  documentOptions?: Record<string, unknown>;
  /** The title to use when the PDF says none it can be trusted for (usually the file's name without its extension). */
  title?: string;
}

/**
 * Reads a PDF's bytes into alphaTex. Never throws: a PDF that cannot be opened comes back as a failure.
 * @param pdfjs - the pdf.js module (`import("pdfjs-dist")`), loaded by the caller
 */
export async function readPdfTab(bytes: Uint8Array, pdfjs: PdfJsModule, options: ReadPdfTabOptions = {}): Promise<PdfTabResult> {
  let read: Awaited<ReturnType<typeof readPages>>;
  try {
    read = await readPages(pdfjs, bytes, options.documentOptions);
  } catch {
    return failure("unreadable");
  }
  try {
    return convertPages(read.pages, { total: read.total, ...(options.title === undefined ? {} : { title: options.title }) });
  } catch {
    return failure("unreadable");
  }
}
