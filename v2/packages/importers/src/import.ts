/**
 * `importScore`: input and option checks, size cap, format detection, then the alphaTab
 * adapter (03 section 4).
 */

import type { ImportOptions, ImportResult } from "@gt/contracts";
import { DEFAULT_TIME_BUDGET_MS, clockFailure, formatSizeCap, importBytes } from "./adapter.js";
import { detectFormat } from "./detect.js";
import { positiveOr } from "./limits.js";

/** Default size cap: 20 MB (03 section 4 rule 5). */
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * Imports a score file (Guitar Pro 3 to 5, GPX, GP7 and later, MusicXML, alphaTex) into the
 * canonical `Score` plus an `ImportReport`.
 *
 * The bytes are untrusted:
 * - `bytes` that is not a `Uint8Array` is `corrupt-file`.
 * - `maxBytes` and `timeBudgetMs` are used only when they are finite numbers above 0;
 *   anything else (`NaN`, negative, zero, infinite) falls back to the default.
 * - Size caps come before any parsing: `maxBytes` (default 20 MB) for every file, then a cap
 *   per detected format: alphaTex 64 KB, uncompressed MusicXML 1 MB, Guitar Pro 3 to 5
 *   2 MB. Past either is `file-too-large`. Zip containers (GP7 and later, `.mxl`) and GPX
 *   have no format cap: `maxBytes` is their only size bound, so raising it above the default
 *   takes those formats outside the measurements below.
 * - Detection is exact and only the detected format's alphaTab importer runs (never
 *   alphaTab's try-every-importer loader): zips by their entry names, Guitar Pro 3 to 5 and
 *   GPX by their magic, MusicXML only when its root element is `score-partwise` or
 *   `score-timewise`, alphaTex only as strict UTF-8 text.
 * - Grammar-free bounds come before alphaTab parses: alphaTex by its size and beat
 *   multipliers (any above 1,000 is refused); Guitar Pro 3 to 5 by the track and bar counts
 *   in the header (and at most 1,000 notice lines, alphaTab's own limit); a zip by its
 *   central directory (at most 1,000 entries, none declaring more than 20 MiB, 64 MiB in
 *   all, no ratio above 200 to 1); GPX by its container's declared size (20 MiB) and a
 *   replay of alphaTab's sector walk (at most one pointer per 4 bytes plus 4,096).
 * - XML text is read with a linear tokenizer before alphaTab builds its tree. MusicXML:
 *   parts, measures, staves and voices outside comments, CDATA and processing instructions,
 *   at most 64 distinct voices (keyed exactly as alphaTab keys them) and 16 lyric lines per
 *   part, `staff-lines`, `frame-strings` and frame-note strings at most 16, `staff-tuning`
 *   lines within the staff lines, at most 2,000 span starts and 20 M span-notes (each span
 *   counted to the end of its part), at most 4,096 grace notes and 64 in a row. GPIF: at
 *   most 16 M characters, chord diagrams and tunings of at most 16 strings, at most 64 notes
 *   in a beat, at most 256 percussion articulations and 16 lyric lines per track.
 * - While alphaTab parses, a guard counts what it builds and stops it at the caps (10,000
 *   bars, 64 tracks, 200,000 track-bars, 200,000 beats, 200,000 notes, 64 notes in a beat,
 *   65 voices in a MusicXML stave, the voices alphaTab splices into MusicXML bars included),
 *   bounds what it decompresses to 256 MiB (each zip entry and GPX container to 20 MiB),
 *   applies the XML bounds to compressed MusicXML and GPIF, refuses a file that places one
 *   bar or voice twice, skips the Guitar Pro 6 to 8 display-settings entries (`PartConfiguration`,
 *   `LayoutConfiguration`, `BinaryStylesheet`, whose readers trust their counts), and before
 *   alphaTab finishes the model refuses a stave of more than 16 strings and note-finishing
 *   walks (let ring, palm mute, slides, hammer-ons, ties) of more than 20 M steps. The
 *   structural caps are applied to the finished model again before conversion. Any of
 *   these is `too-complex`, as is alphaTab's own overflow error.
 * - The time budget (`timeBudgetMs`, default 5 s) is enforced only when `clock` is given:
 *   before and after alphaTab parses, before each track and each bar is converted, and
 *   before the report and validation. alphaTab's own parse is synchronous and cannot be
 *   interrupted. A clock that returns a non-finite value counts as a spent budget, and a
 *   clock that throws is reported the same way with a message saying so (both
 *   `import-timeout`).
 * - File content is never evaluated, failures never carry file bytes, names and texts taken
 *   from the file are sanitised (control, format, separator, surrogate and noncharacter code
 *   points removed, at most 200 code points), and alphaTab's logging is silenced.
 *
 * Containment is best-effort. The shapes below were tried within the default caps on
 * alphaTab 1.9.0 under Node 26 on one Apple silicon machine (process peak RSS, including
 * about 90 MB of runtime, and time inside `importScore`):
 *
 * | Shape tried | Outcome | Peak RSS | Time |
 * | --- | --- | --- | --- |
 * | GP7: one track, 1,990 bars of 100 beats (199,000 beats), 36,000 notes | accepted | 1.13 GB | 0.76 s |
 * | GP7: 11 zip entries understating 20 MiB each, then a 16 M-character GPIF | corrupt-file | 0.87 GB | 0.70 s |
 * | GP7 marked Guitar Pro 6: 2,000 beats of 64 notes (128,000 notes) | accepted | 0.75 GB | 0.60 s |
 * | GP7 drum track: 256 articulations, 180,000 notes naming the last | accepted | 0.67 GB | 0.96 s |
 * | GPX (BCFS): one 16 M-character GPIF | corrupt-file | 0.70 GB | 0.63 s |
 * | GPX (BCFZ): 20 MiB of copy items that write nothing | corrupt-file | 0.18 GB | 1.17 s |
 * | GPX (BCFZ): 6 literal bytes, then 20 MiB of such copy items | corrupt-file | 0.25 GB | 1.20 s |
 * | GPX (BCFZ): 2 MB of copy items that fill 20 MiB | corrupt-file | 0.25 GB | 0.21 s |
 * | Guitar Pro 3 to 5: 64 tracks of 31 bars of 100 beats | accepted | 0.40 GB | 0.14 s |
 * | MusicXML: one part of 64 staves and 3,100 bars (276 KB) | accepted | 0.76 GB | 0.31 s |
 * | MusicXML: 1 MB of notes, of 64 voices, of grace runs, of lyrics | accepted | 0.14 to 0.20 GB | 0.06 to 0.10 s |
 * | alphaTex: 41 shapes filled to 64 KB | accepted or refused | 0.21 GB at most | 0.07 s at most |
 *
 * These are the inputs tried, not a bound on every input: the checks stop every construct
 * known to amplify, but alphaTab's parse still allocates before the guard sees each object,
 * its code paths are not all audited for cost, memory exhaustion cannot be caught, and the
 * figures scale with the machine. Hosts importing untrusted files must run this in a worker
 * with a heap limit (for example `--max-old-space-size=2048` or a Worker's `resourceLimits`)
 * and terminate it after a wall-clock limit, both chosen with margin over the figures above,
 * and must treat a worker that dies or is terminated as a normal failed import (report it as
 * `too-complex` or `import-timeout`), not as a crash.
 *
 * Never throws a JavaScript exception: every failure is a typed `{ ok: false, reason }`.
 *
 * Failures: `file-too-large`, `unrecognised-format` (IM-6), `unsupported-format` (PDF),
 * `corrupt-file` (IM-13), `import-timeout`, `no-tracks`, `too-complex`.
 * @public
 */
export function importScore(bytes: Uint8Array, opts: ImportOptions = {}): ImportResult {
  try {
    if (!(bytes instanceof Uint8Array)) return { ok: false, reason: "corrupt-file", message: "the input is not a byte array" };
    const maxBytes = positiveOr(opts.maxBytes, DEFAULT_MAX_BYTES);
    if (bytes.length > maxBytes) {
      return { ok: false, reason: "file-too-large", message: `the file is ${bytes.length} bytes, over the ${maxBytes}-byte cap` };
    }
    const timeBudgetMs = positiveOr(opts.timeBudgetMs, DEFAULT_TIME_BUDGET_MS);
    let startedAt: number | undefined;
    try {
      startedAt = opts.clock?.();
    } catch {
      return clockFailure(timeBudgetMs);
    }
    if (opts.clock !== undefined && !Number.isFinite(startedAt)) {
      return { ok: false, reason: "import-timeout", message: `the clock gave no usable time; the ${timeBudgetMs} ms budget counts as spent` };
    }
    const detected = detectFormat(bytes, opts.filename);
    if (!detected.ok) return { ok: false, reason: "unrecognised-format", message: "the bytes are not a known score format" };
    if (detected.value === "pdf") {
      return { ok: false, reason: "unsupported-format", message: "PDF is recognised but not importable in v1" };
    }
    const formatCap = formatSizeCap(bytes, detected.value);
    if (formatCap !== null && bytes.length > formatCap.cap) {
      return {
        ok: false,
        reason: "file-too-large",
        message: `the file is ${bytes.length} bytes, over the ${formatCap.cap}-byte cap for ${formatCap.label}`,
      };
    }
    return importBytes(bytes, detected.value, { ...opts, maxBytes, timeBudgetMs }, startedAt);
  } catch {
    return { ok: false, reason: "corrupt-file", message: "the file could not be imported" };
  }
}
