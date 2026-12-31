/** The import report as it is told, in the Library as a file is added and in the player's Import notes. */

import type { Confidence, ImportIssue, ImportIssueCode, IssueSeverity } from "@gt/contracts";
import { safeText } from "../design/text";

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

/** What the notes of songs that were added earlier end on, and what is so now. */
const WAS_STEPPED = "so you will step through them one at a time.";
const NOW_SCROLLED = "so the tab scrolls at a steady pace, without sound.";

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
      const fromReader = g.message.startsWith(PDF_NOTE) ? safeText(g.message.slice(PDF_NOTE.length).replace(WAS_STEPPED, NOW_SCROLLED)) : undefined;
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
