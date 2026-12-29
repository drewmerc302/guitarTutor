/** A chord sheet on its way in, from the worker that read it or from the storage: neither is believed without a look. */

import type { ImportReport } from "@gt/contracts";
import type { ChordSheet, SheetChord, SheetLine, SheetSection } from "@gt/pdftab";
import { NAME_MAX_CHARS, clipText } from "../session/host/protocol";

/** More than the reader makes of any sheet. */
const MAX_LINES = 1000;
const MAX_CHORDS = 1000;
const WORDS_MAX = 400;
const CHORD_MAX = 20;
const SECTION_MAX = 60;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function chordOf(v: unknown, words: string): SheetChord | undefined {
  if (!isObj(v) || typeof v.name !== "string" || typeof v.at !== "number" || !Number.isInteger(v.at) || v.at < 0) return undefined;
  const name = clipText(v.name, CHORD_MAX).trim();
  return /^[A-G]/.test(name) ? { name, at: Math.min(v.at, words.length) } : undefined;
}

/** The sheet with everything in it checked, or `undefined` when it is not one or holds no chord. */
export function sheetOf(v: unknown): ChordSheet | undefined {
  if (!isObj(v) || typeof v.title !== "string" || typeof v.artist !== "string" || !Array.isArray(v.sections)) return undefined;
  const sections: SheetSection[] = [];
  let lines = 0;
  let chords = 0;
  for (const s of v.sections as unknown[]) {
    if (!isObj(s) || typeof s.name !== "string" || !Array.isArray(s.lines)) return undefined;
    const kept: SheetLine[] = [];
    for (const l of s.lines as unknown[]) {
      if (!isObj(l) || typeof l.words !== "string" || !Array.isArray(l.chords)) return undefined;
      const words = clipText(l.words, WORDS_MAX);
      const over = (l.chords as unknown[]).flatMap((c) => chordOf(c, words) ?? []).sort((a, b) => a.at - b.at);
      lines++;
      chords += over.length;
      if (lines > MAX_LINES || chords > MAX_CHORDS) return undefined;
      kept.push({ words, chords: over });
    }
    sections.push({ name: clipText(s.name, SECTION_MAX).trim(), lines: kept });
  }
  if (chords === 0) return undefined;
  const capo = typeof v.capo === "number" && Number.isInteger(v.capo) && v.capo >= 0 && v.capo <= 12 ? v.capo : 0;
  return { title: clipText(v.title, NAME_MAX_CHARS).trim(), artist: clipText(v.artist, NAME_MAX_CHARS).trim(), capo, sections };
}

/** How many chords a sheet has. */
export const chordCount = (sheet: ChordSheet): number => sheet.sections.reduce((n, s) => s.lines.reduce((m, l) => m + l.chords.length, n), 0);

/** What the Library keeps as the report of a chord sheet: a PDF without a track, for there is none, and nothing to warn about. */
export const SHEET_REPORT: ImportReport = {
  format: "pdf",
  tracks: [],
  defaultTrackId: null,
  confidence: { sequence: 0.85, timing: 0.3, articulation: 0.4 },
  issues: [],
};
