/**
 * Reads a tab out of a PDF and hands back alphaTex plus a report.
 * @packageDocumentation
 */

/** The part of pdf.js the reader uses. */
export interface PdfJsModule {
  getDocument(source: Record<string, unknown>): { promise: Promise<unknown>; destroy(): Promise<void> };
  OPS: Readonly<Record<string, number>>;
}

/** What `readPdfTab` returns. */
export type PdfTabResult = { ok: true; alphaTex: string; title: string; artist: string; report: { reader: "vector" | "text"; pages: number; bars: number; notes: number; guessedBars: number[]; rhythmGuessed: boolean; tempoRead: boolean; tuningRead: boolean; skipped: string[] } } | { ok: false; kind: "pictures" | "scan" | "unreadable" | "no-tab" | "too-big"; message: string };

/** Options for `readPdfTab`. */
export interface ReadPdfTabOptions {
  documentOptions?: Record<string, unknown>;
  title?: string;
}

/** Not written yet. */
export function readPdfTab(_bytes: Uint8Array, _pdfjs: PdfJsModule, _options: ReadPdfTabOptions = {}): Promise<PdfTabResult> {
  return Promise.resolve({ ok: false, kind: "unreadable", message: "not written yet" });
}
