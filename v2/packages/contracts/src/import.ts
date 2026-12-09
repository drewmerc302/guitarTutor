/**
 * Import pipeline types (02 section 6, 03 section 4).
 */

import type { MidiNote } from "./theory";
import type { IssueSeverity, Score, ScoreFormat, ValidationCode } from "./score";
import type { Result } from "./result";

/**
 * Fidelity of an imported or compiled piece, each 0 to 1. Sequence (which
 * string and fret, in what order, with what articulation marks) and timing
 * (rhythm) are separate so a rhythm-less source is still usable in step mode.
 * @public
 */
export interface Confidence {
  sequence: number;
  timing: number;
  articulation: number;
}

/**
 * Codes the importer itself reports, beyond the validation codes.
 * - `bend-units-rescaled`: bend values above 12 quarter tones were divided by 25 (info, once per file).
 * - `whammy-ignored`: whammy bar points are recorded and ignored in v1.
 * - `notation-only-track`: a track had no tab staff; strings were assigned and `sequence` capped at 0.6 (warn).
 * - `bend-on-open-string`: the curve is kept for audio, the marker does not move (warn).
 * - `percussion-track`: the track is percussion and cannot be played on the neck.
 * - `empty-track`: the track has no notes.
 * - `chord-unparsed`: a beat's chord name did not parse; the raw text is kept as beat text (info).
 * @public
 */
export type ImporterIssueCode =
  | "bend-units-rescaled"
  | "whammy-ignored"
  | "notation-only-track"
  | "bend-on-open-string"
  | "percussion-track"
  | "empty-track"
  | "chord-unparsed";

/**
 * Every code an import report can carry.
 * @public
 */
export type ImportIssueCode = ImporterIssueCode | ValidationCode;

/**
 * One issue in an import report.
 * @public
 */
export interface ImportIssue {
  severity: IssueSeverity;
  code: ImportIssueCode;
  /**
   * Where the issue lies: `track` is the track id when the issue belongs to
   * one track (IM-7); `bar` is the source bar index, 0-based, when it is local
   * to a bar. Absent for file-level issues.
   */
  where?: { track?: string; bar?: number };
  message: string;
}

/**
 * Summary of one track in an import report.
 * @public
 */
export interface ImportTrackSummary {
  id: string;
  name: string;
  strings: number;
  /** MIDI numbers from string 1 to string N. */
  tuning: MidiNote[];
  capo: number;
  isPercussion: boolean;
  noteCount: number;
  /**
   * This track's fidelity: reduced only by issues on this track (notation-only,
   * percussion, empty) or file-level issues, never by issues on other tracks.
   * `compile` callers pass it as `CompileOptions.confidence`.
   */
  confidence: Confidence;
}

/**
 * What an import found, shown to the user and printed by `gt inspect`.
 * @public
 */
export interface ImportReport {
  format: ScoreFormat;
  tracks: ImportTrackSummary[];
  /**
   * Track proposed for play: the first non-percussion six-string track,
   * otherwise the first non-percussion track; `null` when there is none.
   */
  defaultTrackId: string | null;
  /** The confidence of the track named by `defaultTrackId`; all 0 when it is `null`. */
  confidence: Confidence;
  issues: ImportIssue[];
}

/**
 * Options for `importScore`. Size and time caps protect against hostile
 * files; the time cap needs a clock, which engine purity means is passed in.
 * The importer bounds hostile files with size caps per format, grammar-free
 * pre-scans and a guard that stops the third-party parser at the structural
 * caps, but these are measured bounds on known inputs, not a proof: the
 * parser runs synchronously, cannot be interrupted, and memory exhaustion
 * cannot be caught. Within the caps, worst measured inputs peak near 1.1 GB
 * and under 1 s (alphaTab 1.9.0, Node). Hosts that import untrusted files
 * must call `importScore` inside a worker with a heap limit of at least 2 GB
 * (for example `--max-old-space-size=2048` or Worker `resourceLimits`) and
 * terminate it after a wall-clock limit (10 s is ample).
 * @public
 */
export interface ImportOptions {
  /** Used as a format hint alongside the bytes. */
  filename?: string;
  /** Size cap in bytes (default 20 MB). */
  maxBytes?: number;
  /** Time budget in milliseconds (default 5,000); enforced only when `clock` is given. */
  timeBudgetMs?: number;
  /** Monotonic clock in milliseconds. */
  clock?: () => number;
}

/**
 * A successful import.
 * @public
 */
export interface ImportedScore {
  score: Score;
  report: ImportReport;
}

/**
 * Failure codes of `detectFormat` and `importScore`.
 * - `unrecognised-format`: the bytes are not any known format (IM-6).
 * - `unsupported-format`: recognised but not importable in v1 (PDF).
 * - `corrupt-file`: the parser rejected truncated or damaged data (IM-13).
 * - `file-too-large`: over the size cap.
 * - `import-timeout`: over the time budget.
 * - `no-tracks`: parsed but contains no tracks.
 * - `too-complex`: the file declares or expands to more decompressed bytes,
 *   bars, tracks or notes than the importer's structural caps allow.
 * @public
 */
export type ImportFailure =
  | "unrecognised-format"
  | "unsupported-format"
  | "corrupt-file"
  | "file-too-large"
  | "import-timeout"
  | "no-tracks"
  | "too-complex";

/**
 * Failure codes of `detectFormat`.
 * @public
 */
export type DetectFormatFailure = "unrecognised-format";

/**
 * Return type of `importScore`. Follows the `Result` convention: the failure
 * code is in `reason` (03 section 4 writes it as `code`).
 * @public
 */
export type ImportResult = Result<ImportedScore, ImportFailure>;
