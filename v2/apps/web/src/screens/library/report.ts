/** What an import found, in the words of a guitarist. */

import type { Confidence, ImportFailure, ImportIssue, ImportTrackSummary, ImportVM, ScoreFormat } from "@gt/contracts";
import { METRIC_CLOCK_MIN_CONFIDENCE } from "@gt/viewmodels";
import { safeText } from "../../design/text";
import { issueGroups, PDF_NOTE } from "../../parts/importReport";
import { sizeWords } from "./text";

/** What a rough timing means for playing it, `null` when the timing can be followed at tempo. */
export function timingNote(confidence: Confidence): string | null {
  return confidence.timing < METRIC_CLOCK_MIN_CONFIDENCE ? "The timing is too loose to play along at tempo. You will step through it one note at a time." : null;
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
  "file-too-large": { what: "The file is too big to read.", next: "Export only the guitar tracks and try again." },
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

/** The same in the one sentence the session has for it, for a line in a list of files. */
export const reasonWords = (said: string | null): string => (said === null ? UNREADABLE.what : safeText(said.startsWith(PDF_NOTE) ? said.slice(PDF_NOTE.length) : said));

/** How many problems and warnings the issues of one track (and of the whole file) hold, each place counted once. */
export function issueCounts(issues: readonly ImportIssue[], trackId: string | null): { problems: number; warnings: number } {
  const groups = issueGroups(issues, trackId);
  const of = (severity: ImportIssue["severity"]): number => groups.reduce((sum, g) => (g.severity === severity ? sum + g.count : sum), 0);
  return { problems: of("error"), warnings: of("warn") };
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
