/**
 * From read pages to alphaTex and a report: decides what kind of PDF it is, picks the reader, fits the beats into
 * bars, and says what could not be trusted.
 */

import { toAlphaTex } from "./alphatex";
import { fitBars } from "./fit";
import { readText } from "./ascii";
import { STANDARD_TUNING, type Bar, type Song } from "./model";
import type { PageData } from "./page";
import { Budget, MAX_BARS } from "./limits";
import { namesIn } from "./names";
import { readVector } from "./vector";

export { MAX_BARS };

/** Which reader made the song. */
export type PdfTabReader = "vector" | "text";

/** What was read, and how far to trust it. All bar numbers count from 1. */
export interface PdfTabReport {
  /** `vector`: a tab drawn with numbers as text (Guitar Pro exports and the like); `text`: typed text. */
  reader: PdfTabReader;
  pages: number;
  bars: number;
  notes: number;
  /** Bars whose rhythm did not add up (or, for a text tab, every bar): their notes are spaced by where they sit. */
  guessedBars: number[];
  /** The rhythm of the whole PDF is a guess: it has none to read. */
  rhythmGuessed: boolean;
  tempoRead: boolean;
  tuningRead: boolean;
  /** Things the reader left out or could not do, in plain words. */
  skipped: string[];
}

/** Why a PDF could not be read. */
export type PdfTabFailureKind = "pictures" | "scan" | "unreadable" | "no-tab" | "too-big" | "heavy" | "timeout";

export type PdfTabResult =
  | { ok: true; alphaTex: string; title: string; artist: string; report: PdfTabReport }
  | { ok: false; kind: PdfTabFailureKind; message: string };

const FAILURES: Readonly<Record<PdfTabFailureKind, string>> = {
  pictures: "This PDF is made of pictures of a tab (a web page printed to PDF, for example). GuitarTutor cannot read those yet.",
  scan: "This PDF is a scan. GuitarTutor cannot read scanned tabs.",
  unreadable: "This PDF could not be opened. It may be damaged or locked.",
  "no-tab": "GuitarTutor found no guitar tab in this PDF.",
  "too-big": "This PDF has too many bars to be one song's tab.",
  heavy: "This PDF is too complicated to be one song's tab, so GuitarTutor did not read it.",
  timeout: "Reading this PDF took too long, so GuitarTutor stopped.",
};

/** A failure with its words. */
export const failure = (kind: PdfTabFailureKind): PdfTabResult => ({ ok: false, kind, message: FAILURES[kind] });

const NOTE_PC: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Note names from the lowest string up ("D# G# C# F# A# D#") as MIDI notes with string 1 first; `null` when they do not read. */
export function parseTuning(names: readonly string[]): number[] | null {
  if (names.length !== 6) return null;
  const out: number[] = [];
  const low = [...names].reverse();
  for (let i = 0; i < 6; i++) {
    const m = /^([A-Ga-g])([#♯b♭]?)/.exec(low[i] ?? "");
    const ref = STANDARD_TUNING[i];
    const pc0 = m === null ? undefined : NOTE_PC[(m[1] ?? "").toUpperCase()];
    if (m === null || pc0 === undefined || ref === undefined) return null;
    const pc = pc0 + (m[2] === "#" || m[2] === "♯" ? 1 : 0) - (m[2] === "b" || m[2] === "♭" ? 1 : 0);
    let best: number | undefined;
    for (let d = -6; d <= 6; d++) {
      const v = ref + d;
      if ((((v - pc) % 12) + 12) % 12 === 0 && (best === undefined || Math.abs(v - ref) < Math.abs(best - ref))) best = v;
    }
    if (best === undefined) return null;
    out.push(best);
  }
  return out;
}

interface Header {
  tuning: number[] | null;
  title: string;
  artist: string;
}

/** Title, artist and tuning from the first page's text. */
function readHeader(first: PageData | undefined): Header {
  const text = first?.text ?? "";
  const t = /Tuning:\s*([A-G][#♯b♭]?(?:\s+[A-G][#♯b♭]?){5})/.exec(text);
  const tuning = t?.[1] === undefined ? null : parseTuning(t[1].split(/\s+/));
  return { tuning, ...namesIn(text) };
}

/** The tempo of a tab whose file says none and whose rhythm is not known either: it is only the pace it goes by at. */
const UNKNOWN_TEMPO = 80;
/** The tempo of one that has its rhythm, and only says no tempo. */
const PLAIN_TEMPO = 120;
const TEMPO_WORDS = [/\b(?:tempo|bpm)\b\s*[:=(-]*\s*(?:[♩♪]\s*=\s*)?(\d{2,3})\b(?!\s*%)/i, /\b(\d{2,3})\s*bpm\b/i, /[♩♪]\s*=\s*(\d{2,3})\b/];

/** A tempo said in words anywhere on the pages: "Tempo: 96", "96 bpm". */
function tempoIn(pages: readonly PageData[]): number | null {
  for (const { text } of pages) {
    for (const said of TEMPO_WORDS) {
      const bpm = Number(said.exec(text)?.[1]);
      if (bpm >= 30 && bpm <= 300) return bpm;
    }
  }
  return null;
}

const SKIP_REPEATS = "The tab has repeat marks (D.S., D.C. or a coda). The bars are played once, as written out.";

const noteCount = (bars: readonly Bar[]): number => bars.reduce((n, b) => n + b.beats.reduce((m, t) => m + t.notes.length + t.grace.length, 0), 0);

/** Options for `convertPages`. */
export interface ConvertOptions {
  /** Pages the PDF has, when `pages` holds only the first of them. */
  total?: number;
  /** The title to use when the PDF's own heading says none (a text tab has no heading to trust): usually the file's name. */
  title?: string;
  /** What the read may cost; one that goes past it is refused. */
  budget?: Budget;
}

/**
 * Turns the pages of a PDF into alphaTex. Order of readers: a tab drawn with numbers as text, then typed text. A PDF
 * that has neither is refused with the reason: pictures of a tab, or a scan.
 */
export function convertPages(pages: readonly PageData[], options: ConvertOptions = {}): PdfTabResult {
  const total = options.total ?? pages.length;
  const header = readHeader(pages[0]);
  let reader: PdfTabReader = "vector";
  let tempo: number | null = null;
  let tuning: number[] | null = header.tuning;
  const budget = options.budget ?? new Budget();
  const drawn = readVector(pages, budget);
  let bars: Bar[] = drawn.bars;
  if (noteCount(bars) > 0) {
    tempo = drawn.tempo;
  } else {
    const typed = readText(pages, budget);
    bars = typed.bars;
    if (noteCount(bars) > 0) {
      reader = "text";
      if (tuning === null && typed.names !== null && typed.names.every((n) => n !== "")) tuning = parseTuning([...typed.names].reverse());
    }
  }
  if (noteCount(bars) === 0) {
    const letters = pages.reduce((n, p) => n + p.chars.length, 0);
    const pictures = pages.reduce((n, p) => n + p.images, 0);
    if (pictures > 0) return failure(letters < 20 ? "scan" : "pictures");
    return failure(letters === 0 ? "scan" : "no-tab");
  }
  if (bars.length > MAX_BARS) return failure("too-big");
  tempo ??= tempoIn(pages);

  const own = reader === "vector" ? header.title : "";
  const title = own !== "" ? own : (options.title?.trim() ?? "") !== "" ? (options.title ?? "").trim() : "Untitled";
  const song: Song = { title, artist: reader === "vector" ? header.artist : "", tuning: tuning ?? [...STANDARD_TUNING], tempo: tempo ?? PLAIN_TEMPO, bars };
  fitBars(song);
  const guessed = song.bars.flatMap((b, i) => (reader === "text" || !b.rhythmOk ? [i + 1] : []));
  // Most bars guessed: the PDF's rhythm is not in a form this reader knows (another engraver's music font, say).
  const rhythmGuessed = reader === "text" || guessed.length > song.bars.length / 2;
  if (rhythmGuessed && tempo === null) song.tempo = UNKNOWN_TEMPO;
  const guessedBars = guessed;
  const skipped: string[] = [];
  if (total > pages.length) skipped.push(`Only the first ${String(pages.length)} of ${String(total)} pages were read.`);
  if (pages.some((p) => /\bD\.?\s?[SC]\.?\b|\bcoda\b|\bto coda\b/i.test(p.text))) skipped.push(SKIP_REPEATS);
  return {
    ok: true,
    alphaTex: toAlphaTex(song),
    title: song.title,
    artist: song.artist,
    report: { reader, pages: pages.length, bars: song.bars.length, notes: noteCount(song.bars), guessedBars, rhythmGuessed, tempoRead: tempo !== null, tuningRead: tuning !== null, skipped },
  };
}
