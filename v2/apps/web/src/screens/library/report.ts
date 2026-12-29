/** What an import found, in the words of a guitarist. */

import type { Confidence, ImportFailure, ImportIssue, ImportIssueCode, ImportTrackSummary, ImportVM, IssueSeverity, ScoreFormat } from "@gt/contracts";
import { METRIC_CLOCK_MIN_CONFIDENCE } from "@gt/viewmodels";
import { safeText } from "../../design/text";
import { sizeWords } from "./text";

export type TrustKey = "notes" | "timing" | "techniques";

/** How far one thing can be trusted: `level` 0 to 3 and the word that goes with it. */
export interface TrustLine {
  key: TrustKey;
  label: string;
  level: 0 | 1 | 2 | 3;
  word: string;
}

const TRUST_WORDS = ["Not to be trusted", "Rough", "Mostly right", "Reliable"] as const;

/** Where one level begins: a file written note by note is 1, a guess from notation alone about 0.6. */
function levelOf(value: number): TrustLine["level"] {
  if (value >= 0.9) return 3;
  if (value >= 0.6) return 2;
  return value >= 0.3 ? 1 : 0;
}

/** Notes, timing and techniques, each with its word. */
export function trustLines(confidence: Confidence): TrustLine[] {
  const line = (key: TrustKey, label: string, value: number): TrustLine => {
    const level = levelOf(value);
    return { key, label, level, word: TRUST_WORDS[level] };
  };
  return [
    line("notes", "Notes", confidence.sequence),
    line("timing", "Timing", confidence.timing),
    line("techniques", "Techniques", confidence.articulation),
  ];
}

/** What a rough timing means for playing it, `null` when the timing can be followed at tempo. */
export function timingNote(confidence: Confidence): string | null {
  return confidence.timing < METRIC_CLOCK_MIN_CONFIDENCE ? "The timing is too loose to play along at tempo. You will step through it one note at a time." : null;
}

/** The same kind of issue in one or more places. */
export interface IssueGroup {
  key: string;
  severity: IssueSeverity;
  /** What is wrong, in words. */
  title: string;
  /** Places in the file. */
  count: number;
  /** Bars (1-based) where it happens, in order, each once. */
  bars: number[];
  /** The importer's own sentence, kept only for a kind of issue this list has no words for. */
  detail: string | null;
}

const TITLES: Partial<Record<ImportIssueCode, string>> = {
  "bend-units-rescaled": "Bend sizes were adjusted to fit",
  "whammy-ignored": "Whammy bar dips are left out",
  "notation-only-track": "This track has no tab, so strings and frets were chosen for you",
  "bend-on-open-string": "A bend on an open string: it sounds, but the marker stays put",
  "percussion-track": "Drum tracks cannot be shown on the neck",
  "empty-track": "A track has no notes",
  "chord-unparsed": "A chord name was not understood and is shown as written",
  "pitch-mismatch": "A note does not match its string and fret",
  "overlapping-notes": "Two notes overlap on one string",
  "bar-underfilled": "A bar has fewer beats than its time signature says",
  "bar-overfilled": "A bar has more beats than its time signature says",
  "tie-mismatch": "A tied note does not match the note it continues",
  "string-out-of-range": "A note is on a string the track does not have",
  "fret-out-of-range": "A note is on a fret beyond the end of the neck",
};

/**
 * What the PDF reader's issues start with (`PDF_NOTE_PREFIX` of src/import/pdf, which a screen may not import: a test holds
 * the two the same). The contract has no code of its own for them, so they share one, and the sentence is the title.
 */
export const PDF_NOTE = "PDF: ";

const SEVERITY_ORDER: Record<IssueSeverity, number> = { error: 0, warn: 1, info: 2 };

/** The issues of one track and of the whole file, each once, the same kind together; problems first. */
export function issueGroups(issues: readonly ImportIssue[], trackId: string | null): IssueGroup[] {
  const seen = new Set<string>();
  const groups = new Map<string, { severity: IssueSeverity; code: ImportIssueCode; message: string; count: number; bars: Set<number> }>();
  for (const issue of issues) {
    const track = issue.where?.track;
    if (trackId !== null && track !== undefined && track !== trackId) continue;
    const bar = issue.where?.bar;
    const once = `${issue.severity}|${issue.code}|${track ?? ""}|${bar === undefined ? "" : String(bar)}|${issue.message}`;
    if (seen.has(once)) continue;
    seen.add(once);
    // The reader's notes share a code, so what tells two of them apart is the sentence.
    const key = issue.message.startsWith(PDF_NOTE) ? `${issue.severity}:${issue.code}:${issue.message}` : `${issue.severity}:${issue.code}`;
    const group = groups.get(key) ?? { severity: issue.severity, code: issue.code, message: issue.message, count: 0, bars: new Set<number>() };
    group.count++;
    // The importer counts bars from 0; the player counts from 1.
    if (bar !== undefined) group.bars.add(bar + 1);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, g]): IssueGroup => {
      // The codes come from stored data: "constructor" is not a kind of issue the object knows by its own name.
      const fromReader = g.message.startsWith(PDF_NOTE) ? safeText(g.message.slice(PDF_NOTE.length)) : undefined;
      const title = fromReader ?? (Object.hasOwn(TITLES, g.code) ? TITLES[g.code] : undefined);
      return {
        key,
        severity: g.severity,
        title: title ?? "Something in the file looks odd",
        count: g.count,
        bars: [...g.bars].sort((a, b) => a - b),
        detail: title === undefined ? safeText(g.message) : null,
      };
    })
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (a.bars[0] ?? Infinity) - (b.bars[0] ?? Infinity));
}

/** Bars in words: "bar 5", "bars 3, 7 and 9", "bars 3, 7, 9, 12 and 8 more". */
export function barsWords(bars: readonly number[], shown = 4): string {
  const [first] = bars;
  if (first === undefined) return "";
  if (bars.length === 1) return `bar ${String(first)}`;
  if (bars.length <= shown) return `bars ${bars.slice(0, -1).join(", ")} and ${String(bars[bars.length - 1])}`;
  return `bars ${bars.slice(0, shown).join(", ")} and ${String(bars.length - shown)} more`;
}

const SEVERITY_WORDS: Record<IssueSeverity, string> = { error: "Problem", warn: "Warning", info: "Note" };

/** The word for how serious an issue is. */
export function severityWords(severity: IssueSeverity): string {
  return SEVERITY_WORDS[severity];
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const NAME_CHARS = 60;

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** A track as one row of the track list: its name, and strings, tuning, capo and notes. */
export function trackWords(track: ImportTrackSummary): { name: string; detail: string } {
  // Tunings come from the highest string; a guitarist reads from the lowest.
  const tuning = [...track.tuning].reverse().map((midi) => NOTE_NAMES[((midi % 12) + 12) % 12] ?? "");
  const parts = [plural(track.strings, "string"), ...(tuning.length === 0 ? [] : [tuning.join(" ")]), ...(track.capo > 0 ? [`capo ${String(track.capo)}`] : []), plural(track.noteCount, "note")];
  return { name: safeText(track.name, NAME_CHARS), detail: parts.join(", ") };
}

const FORMAT_WORDS: Record<ScoreFormat, string> = {
  gp3: "Guitar Pro 3",
  gp4: "Guitar Pro 4",
  gp5: "Guitar Pro 5",
  gpx: "Guitar Pro 6",
  gp: "Guitar Pro 7 or 8",
  musicxml: "MusicXML",
  alphatex: "alphaTex",
  pdf: "PDF",
};

/** The format of a file in words: "Guitar Pro 5". */
export function formatWords(format: ScoreFormat): string {
  return FORMAT_WORDS[format];
}

const FAILURES: Record<ImportFailure, { what: string; next: string }> = {
  "unrecognised-format": { what: "This is not a guitar score file.", next: "Use a Guitar Pro, PDF, MusicXML, alphaTex or chord sheet file." },
  "unsupported-format": { what: "This kind of file cannot be read yet.", next: "Use a Guitar Pro, PDF, MusicXML, alphaTex or chord sheet file instead." },
  "corrupt-file": { what: "The file is damaged.", next: "Download it again, or export it again from the program that made it." },
  "file-too-large": { what: "The file is bigger than 20 MB.", next: "Export only the guitar tracks and try again." },
  "import-timeout": { what: "Reading the file took too long.", next: "Try again, or use a smaller file." },
  "no-tracks": { what: "There is no guitar track in this file.", next: "A file with only drums, or with nothing in it, has nothing to play on the neck." },
  "too-complex": { what: "The file is too big and complicated to read safely.", next: "Export only the guitar track and try again." },
};

const UNREADABLE = { what: "The file could not be read.", next: "Try again." };
const PDF_NEXT = "A PDF exported from Guitar Pro or a program like it can be read. So can a Guitar Pro, MusicXML or alphaTex file.";

/**
 * What is wrong with a file that could not be read, and what to do. `said` is the file's reader's own sentence when it has
 * one (the PDF reader's, which starts with `PDF_NOTE`): it knows more than the code does.
 */
export function failureWords(failure: ImportFailure | null, said?: string | null): { what: string; next: string } {
  if (said?.startsWith(PDF_NOTE) === true) return { what: safeText(said.slice(PDF_NOTE.length)), next: PDF_NEXT };
  return failure === null ? UNREADABLE : FAILURES[failure];
}

/** How many problems and warnings the issues of one track (and of the whole file) hold, each place counted once. */
export function issueCounts(issues: readonly ImportIssue[], trackId: string | null): { problems: number; warnings: number } {
  const seen = new Set<string>();
  let problems = 0;
  let warnings = 0;
  for (const issue of issues) {
    const track = issue.where?.track;
    if (trackId !== null && track !== undefined && track !== trackId) continue;
    const once = `${issue.severity}|${issue.code}|${track ?? ""}|${issue.where?.bar === undefined ? "" : String(issue.where.bar)}|${issue.message}`;
    if (seen.has(once)) continue;
    seen.add(once);
    if (issue.severity === "error") problems++;
    else if (issue.severity === "warn") warnings++;
  }
  return { problems, warnings };
}

/** The counts in words: "no problems or warnings", "1 problem", "3 warnings", "1 problem and 3 warnings". */
export function countsWords({ problems, warnings }: { problems: number; warnings: number }): string {
  const parts = [...(problems > 0 ? [plural(problems, "problem")] : []), ...(warnings > 0 ? [plural(warnings, "warning")] : [])];
  return parts.length === 0 ? "no problems or warnings" : parts.join(" and ");
}

/** What is going on with the file in hand, for the status line: "File 1 of 2. Reading song.gp5, 12.4 MB." */
export function importSaid(fileName: string | null, vm: ImportVM, place: string | null, size: number | null): string {
  if (fileName === null) return "";
  const name = safeText(fileName, NAME_CHARS);
  const where = place === null ? "" : `${place}. `;
  if (vm.status === "failed") {
    const { what, next } = failureWords(vm.failure, vm.message);
    // The heading that has the focus says which file: this says what is wrong, once.
    return `${where}Could not be added. ${what} ${next}`;
  }
  const report = vm.report;
  if (vm.status === "done" && report !== null) {
    const chosen = vm.tracks.find((t) => t.selected)?.id ?? null;
    return `${where}Read ${name}: ${formatWords(report.format)}, ${plural(vm.tracks.length, "track")}, ${countsWords(issueCounts(report.issues, chosen))}.`;
  }
  const big = size === null ? "" : sizeWords(size);
  return `${where}Reading ${name}${big === "" ? "" : `, ${big}`}.`;
}

/** What was done with the file: "Canceled song.gp5. Nothing was added." */
export function cancelledWords(fileName: string): string {
  return `Canceled ${safeText(fileName, NAME_CHARS)}. Nothing was added.`;
}
