/**
 * The import report: track summaries, issues, per-track confidence and the default track
 * (02 section 6, 03 section 4). Knows nothing about alphaTab.
 */

import type { Confidence, ImportIssue, ImportIssueCode, ImportReport, ImportTrackSummary, Score, ScoreFormat, Track } from "@gt/contracts";
import { validate } from "@gt/score";
import { MAX_ISSUES, nameForMessage } from "./limits.js";

/** Notation-only tracks are capped at this sequence confidence (02 section 6). */
export const NOTATION_ONLY_SEQUENCE = 0.6;

/** What the adapter observed about one track, beyond the track itself. */
export interface TrackFacts {
  /** Some notes had no string and fret and went through the string-assignment pass. */
  notationOnly: boolean;
  /** Notes of a notation-only track that could not be placed on the neck and were dropped. */
  droppedNotes: number;
  /** The General MIDI program the file gives the track (0 to 127), when it gives one. */
  program?: number;
  /** First source bar (0-based) with whammy bar points, when any. */
  whammyBar?: number;
  /**
   * Source bars (0-based) of bends marked on an open string, one entry per note, at most
   * {@link MAX_ISSUES} (see `pushCapped`).
   */
  openStringBends: number[];
  /**
   * Beats whose chord name did not parse: source bar (0-based), the sanitised name, and
   * whether it was kept as the beat's text (it is not when the beat already had text); at
   * most {@link MAX_ISSUES}.
   */
  unparsedChords: { bar: number; name: string; kept: boolean }[];
  /** Unparsed chords left out of `unparsedChords` once it was full. */
  omittedChords: number;
  /** Open-string bends left out of `openStringBends` once it was full. */
  omittedBends: number;
}

/**
 * Appends to a fact list while it holds fewer than {@link MAX_ISSUES} entries (no report can
 * list more), so a hostile file cannot grow it with every note; returns false, appending
 * nothing, once it is full. The caller counts what was left out.
 */
export function pushCapped<T>(list: T[], item: T): boolean {
  if (list.length >= MAX_ISSUES) return false;
  list.push(item);
  return true;
}

/** What the adapter observed about the whole file. */
export interface FileFacts {
  /** At least one bend value went through the value guard (rule 1). */
  bendUnitsRescaled: boolean;
}

const FULL: Confidence = { sequence: 1, timing: 1, articulation: 1 };
const NONE: Confidence = { sequence: 0, timing: 0, articulation: 0 };

/**
 * Collects issues up to {@link MAX_ISSUES}. Past the cap it keeps the first 999 and ends the
 * list with one summary issue counting the rest. The contracts have no code for a summary,
 * so it reuses an existing one: the code of the first issue left out, at `info` severity,
 * with no `where`.
 */
class IssueList {
  readonly items: ImportIssue[] = [];
  private omitted = 0;
  private firstOmitted: ImportIssueCode | undefined;

  push(issue: ImportIssue): void {
    if (this.items.length < MAX_ISSUES) {
      this.items.push(issue);
      return;
    }
    this.omit(1, issue.code);
  }

  /** Counts `count` issues with `code` that were never built (their facts were capped). */
  omit(count: number, code: ImportIssueCode): void {
    if (count <= 0) return;
    if (this.omitted === 0) this.firstOmitted = code;
    this.omitted += count;
  }

  finish(): ImportIssue[] {
    if (this.omitted === 0) return this.items;
    const moved = this.items.pop();
    const first = moved?.code ?? this.firstOmitted;
    const count = this.omitted + (moved === undefined ? 0 : 1);
    if (first !== undefined) {
      this.items.push({
        severity: "info",
        code: first,
        message: `${count} more issues are not listed (the report lists at most ${MAX_ISSUES}); this entry reuses the code of the first one left out`,
      });
    }
    return this.items;
  }
}

/**
 * Builds the report for a converted score. Issue order: file-level issues, then each track's
 * importer issues, then `validate` issues; at most {@link MAX_ISSUES} in all (see
 * `IssueList`: past the cap the last entry is an `info` summary that reuses the code of the
 * first issue left out). Track names inside messages are cut to 60 code points.
 * Confidence starts at 1.0 for sequence, timing and articulation and is reduced only by a
 * track's own issues: an empty track has nothing to play (all 0); a percussion track cannot
 * be played on the neck (sequence and articulation 0, timing kept); a notation-only track has
 * `sequence` capped at 0.6. `checkBudget` (throws when the time budget is spent) runs before
 * validation.
 */
export function buildReport(
  score: Score,
  format: ScoreFormat,
  facts: readonly TrackFacts[],
  file: FileFacts,
  checkBudget: () => void = () => undefined,
): ImportReport {
  const issues = new IssueList();
  if (file.bendUnitsRescaled) {
    issues.push({
      severity: "info",
      code: "bend-units-rescaled",
      message: "bend values above 12 quarter tones were divided by 25 (the file scales bends 25 times larger)",
    });
  }

  const tracks: ImportTrackSummary[] = score.tracks.map((track, i) => {
    const fact = facts[i] ?? { notationOnly: false, droppedNotes: 0, openStringBends: [], unparsedChords: [], omittedChords: 0, omittedBends: 0 };
    const noteCount = countNotes(track);
    const name = nameForMessage(track.name);
    let confidence: Confidence = { ...FULL };
    const where = { track: track.id };
    if (track.isPercussion) {
      issues.push({ severity: "info", code: "percussion-track", where, message: `"${name}" is percussion and cannot be played on the neck` });
      confidence = { sequence: 0, timing: 1, articulation: 0 };
    }
    if (fact.notationOnly) {
      const dropped = fact.droppedNotes > 0 ? `; ${fact.droppedNotes} notes outside the neck were dropped` : "";
      issues.push({
        severity: "warn",
        code: "notation-only-track",
        where,
        message: `"${name}" has no tab: strings were assigned and sequence confidence is capped at ${NOTATION_ONLY_SEQUENCE}${dropped}`,
      });
      confidence = { ...confidence, sequence: Math.min(confidence.sequence, NOTATION_ONLY_SEQUENCE) };
    }
    if (noteCount === 0) {
      issues.push({ severity: "info", code: "empty-track", where, message: `"${name}" has no notes` });
      confidence = { ...NONE };
    }
    if (fact.whammyBar !== undefined) {
      issues.push({
        severity: "info",
        code: "whammy-ignored",
        where: { track: track.id, bar: fact.whammyBar },
        message: `"${name}" uses the whammy bar (first in bar ${fact.whammyBar + 1}); whammy points are ignored in v1`,
      });
    }
    for (const bar of fact.openStringBends) {
      issues.push({
        severity: "warn",
        code: "bend-on-open-string",
        where: { track: track.id, bar },
        message: `bar ${bar + 1}: a bend is marked on an open string; the curve is kept for audio, the marker does not move`,
      });
    }
    for (const chord of fact.unparsedChords) {
      issues.push({
        severity: "info",
        code: "chord-unparsed",
        where: { track: track.id, bar: chord.bar },
        message: `bar ${chord.bar + 1}: chord name "${nameForMessage(chord.name)}" did not parse${chord.kept ? "; it is kept as beat text" : ""}`,
      });
    }
    issues.omit(fact.omittedBends, "bend-on-open-string");
    issues.omit(fact.omittedChords, "chord-unparsed");
    return {
      id: track.id,
      name: track.name,
      strings: track.instrument.tuning.length,
      tuning: [...track.instrument.tuning],
      capo: track.instrument.capo,
      isPercussion: track.isPercussion,
      ...(fact.program === undefined ? {} : { program: fact.program }),
      noteCount,
      confidence,
    };
  });

  checkBudget();
  for (const v of validate(score)) {
    issues.push({ severity: v.severity, code: v.code, where: { track: v.where.track, bar: v.where.bar }, message: v.message });
  }

  const defaultTrack = pickDefaultTrack(tracks);
  return {
    format,
    tracks,
    defaultTrackId: defaultTrack?.id ?? null,
    confidence: defaultTrack ? { ...defaultTrack.confidence } : { ...NONE },
    issues: issues.finish(),
  };
}

/** Rule 3: the first non-percussion six-string track, otherwise the first non-percussion track. */
function pickDefaultTrack(tracks: readonly ImportTrackSummary[]): ImportTrackSummary | undefined {
  return tracks.find((t) => !t.isPercussion && t.strings === 6) ?? tracks.find((t) => !t.isPercussion);
}

function countNotes(track: Track): number {
  let n = 0;
  for (const bar of track.bars) for (const voice of bar.voices) for (const beat of voice) n += beat.notes.length;
  return n;
}
