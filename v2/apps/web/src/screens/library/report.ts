/** What an import found, in the words of a guitarist. */

import type { Confidence, ImportFailure, ImportIssue, ImportTrackSummary, IssueSeverity, ScoreFormat } from "@gt/contracts";

export type TrustKey = "notes" | "timing" | "techniques";

/** How far one thing can be trusted: `level` 0 to 3 and the word that goes with it. */
export interface TrustLine {
  key: TrustKey;
  label: string;
  level: 0 | 1 | 2 | 3;
  word: string;
}

/** Notes, timing and techniques, each with its word. */
export function trustLines(_confidence: Confidence): TrustLine[] {
  throw new Error("not built yet");
}

/** What a rough timing means for playing it, `null` when the timing can be followed at tempo. */
export function timingNote(_confidence: Confidence): string | null {
  throw new Error("not built yet");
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

/** The issues of one track and of the whole file, each once, the same kind together; problems first. */
export function issueGroups(_issues: readonly ImportIssue[], _trackId: string | null): IssueGroup[] {
  throw new Error("not built yet");
}

/** Bars in words: "bar 5", "bars 3, 7 and 9", "bars 3, 7, 9, 12 and 8 more". */
export function barsWords(_bars: readonly number[], _shown?: number): string {
  throw new Error("not built yet");
}

/** The word for how serious an issue is. */
export function severityWords(_severity: IssueSeverity): string {
  throw new Error("not built yet");
}

/** A track as one row of the track list: its name, and strings, tuning, capo and notes. */
export function trackWords(_track: ImportTrackSummary): { name: string; detail: string } {
  throw new Error("not built yet");
}

/** The format of a file in words: "Guitar Pro 5". */
export function formatWords(_format: ScoreFormat): string {
  throw new Error("not built yet");
}

/** What is wrong with a file that could not be read, and what to do. */
export function failureWords(_failure: ImportFailure | null): { what: string; next: string } {
  throw new Error("not built yet");
}
