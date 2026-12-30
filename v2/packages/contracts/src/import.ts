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
  /**
   * What the track sounds as in the file: a General MIDI program from 0 (24 to 31 are
   * guitars, 32 to 39 basses). Left out when the file gives none in that range.
   */
  program?: number;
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
 * pre-scans (structural counts, list sizes per element, lengths of names the
 * third-party parser uses as lookup keys), value checks on the numbers that
 * parser trusts to size arrays and bound loops, and a guard that stops that
 * parser at the structural caps and bounds the work of its per-note lookups
 * and link walks. These are best-effort bounds measured on known inputs, not
 * a proof: the parser runs synchronously, cannot be interrupted, and memory
 * exhaustion cannot be caught. Shapes tried within the default caps
 * (alphaTab 1.9.0, Node 26, one machine; process peak RSS and import time)
 * include:
 *
 * | Shape tried | Peak RSS | Time |
 * | --- | --- | --- |
 * | GP7, 199,000 beats and 36,000 notes | 1.12 GB | 0.82 s |
 * | GP7, 200,000 beats with 16 lyric lines of 900,000 characters | 1.12 GB | 1.09 s |
 * | GP7, understated 20 MiB zip entries and a 16 M-character GPIF | 0.85 GB | 0.80 s |
 * | GP7 drum track, 256 articulations and 180,000 notes | 0.66 GB | 0.50 s |
 * | GPX, 20 MiB of compressed data that writes nothing | 0.18 GB | 1.10 s |
 * | MusicXML, one part of 64 staves and 3,100 bars | 0.75 GB | 0.35 s |
 * | Guitar Pro 3 to 5, 64 tracks of 31 bars of 100 beats | 0.40 GB | 0.16 s |
 * | Guitar Pro 3 to 5, 64 tracks of 20 bars of 100 tempo changes | 0.42 GB | 1.07 s |
 * | alphaTex, 24 shapes filled to 64 KB | 0.20 GB at most | 0.06 s at most |
 *
 * `importScore` lists every shape tried. Other inputs or machines may exceed
 * these figures. Hosts that import untrusted files must call `importScore`
 * inside a worker with a heap limit
 * (for example `--max-old-space-size=2048` or Worker `resourceLimits`) and
 * terminate it after a wall-clock limit, both chosen with margin over those
 * figures, and must treat a worker that dies or is terminated as a normal
 * failed import (`too-complex` or `import-timeout`), not a crash. Raising
 * `maxBytes` above its default raises the only file-size bound on zip (GP7
 * and later, `.mxl`) and GPX files; what they decompress stays bounded, and
 * MusicXML text, compressed or not, is refused past 1,048,576 characters.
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
