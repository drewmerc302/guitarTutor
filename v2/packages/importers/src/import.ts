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
 *   have no format cap on the file: `maxBytes` is their only file-size bound, so raising it
 *   above the default takes those formats outside the measurements below. What they
 *   decompress is bounded separately (20 MiB per entry or container, 256 MiB in all), and
 *   MusicXML text, compressed in `.mxl` or not, is refused as `too-complex` past
 *   1,048,576 characters. alphaTex is also refused as `too-complex` when its size in
 *   characters times (its count of `\track`, `\staff` and `\voice` tags + 1) exceeds
 *   200,000, so a file with one such tag is limited to 100,000 characters and one with six
 *   to about 28,500.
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
 * - XML text is read with a linear tokenizer before alphaTab builds its tree. Both formats:
 *   no element may hold more children of one name than its list cap (the real list
 *   containers are capped by the structural cap of what they hold, such as bars, beats,
 *   notes, measures or tracks; any other list at 1,024), and names and ids alphaTab uses as
 *   lookup keys are at most 256 characters. MusicXML: parts, measures, staves and voices
 *   outside comments, CDATA and processing instructions, at most 64 distinct voices (keyed
 *   exactly as alphaTab keys them, part ids decoded as alphaTab decodes them) and 16 lyric
 *   lines per part, `staff-lines`, `frame-strings` and frame-note strings at most 16,
 *   `staff-tuning` lines within the staff lines, at most 8,192 notes in a measure, at most
 *   2,000 span and wavy-line starts and 20 M span-notes (each counted to the end of its
 *   part), at most 4,096 grace notes and 64 in a row. GPIF: at most 16 M characters, chord
 *   diagrams and tunings of at most 16 strings, at most 64 notes and 8 `Whammy` elements in
 *   a beat, at most 256 percussion articulations per track (under `Articulations` or an
 *   element's `Name`), percussion names without child elements, 16 lyric lines per track.
 * - While alphaTab parses, a guard counts what it builds and stops it at the caps (10,000
 *   bars, 64 tracks, 200,000 track-bars, 200,000 beats, 200,000 notes, 64 notes in a beat,
 *   65 voices in a MusicXML stave, the voices alphaTab splices into MusicXML bars included,
 *   2,000,000 bend and whammy points with alphaTab's per-reference copies of Guitar Pro 6 to
 *   8 beats and notes included, 256 on one note or beat), bounds what it decompresses to
 *   256 MiB (each zip entry and GPX container to 20 MiB), applies the XML bounds to
 *   compressed MusicXML and GPIF, refuses a file that places one bar or voice twice, skips
 *   the Guitar Pro 6 to 8 display-settings entries (`PartConfiguration`,
 *   `LayoutConfiguration`, `BinaryStylesheet`, whose readers trust their counts), replaces
 *   alphaTab's per-note percussion articulation scan with an indexed lookup of the same
 *   result (keys of at most 1,024 characters, 100 M characters in all), bounds alphaTab's
 *   MusicXML link pass (ties, slurs, slides, wavy lines) to 20 M steps with a beat lookup of
 *   the same result, and before alphaTab finishes the model refuses a stave of more than 16
 *   strings and note-finishing walks (let ring, palm mute, slides, hammer-ons, ties) of more
 *   than 20 M steps. The structural caps are applied to the finished model again before
 *   conversion. Any of these is `too-complex`, as is alphaTab's own overflow error.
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
 * | GP7: one track, 1,990 bars of 100 beats (199,000 beats), 36,000 notes | accepted | 1.12 GB | 0.82 s |
 * | GP7: 200,000 beats over 2,000 definitions, with 80,000 tempo automations | accepted | 0.91 GB | 0.63 s |
 * | GP7: the same, with 16 track lyric lines of 900,000 characters | accepted | 1.12 GB | 1.09 s |
 * | GP7: the same, each definition with 2 whammies (1.6 M points once copied) | accepted | 0.82 GB | 0.52 s |
 * | GP7: the same, each definition with 8 whammies | too-complex (point cap) | 0.43 GB | 0.20 s |
 * | GP7: 11 zip entries understating 20 MiB each, then a 16 M-character GPIF of empty elements | too-complex (list cap) | 0.47 GB | 0.39 s |
 * | GP7: the same with the elements nested 1,024 to a parent | corrupt-file | 0.85 GB | 0.80 s |
 * | GP7 marked Guitar Pro 6: 2,000 beats of 64 notes (128,000 notes) | accepted | 0.53 GB | 0.41 s |
 * | GP7 drum track: 256 articulations under a 256-character name, 180,000 notes naming the last | accepted | 0.66 GB | 0.50 s |
 * | GPX (BCFS): one 16 M-character GPIF, elements nested 1,024 to a parent | corrupt-file | 0.70 GB | 0.66 s |
 * | GPX (BCFZ): 20 MiB of copy items that write nothing | corrupt-file | 0.18 GB | 1.10 s |
 * | GPX (BCFZ): 6 literal bytes, then 20 MiB of such copy items | corrupt-file | 0.25 GB | 1.20 s |
 * | GPX (BCFZ): 2 MB of copy items that fill 20 MiB | corrupt-file | 0.28 GB | 0.22 s |
 * | Guitar Pro 3 to 5: 64 tracks of 31 bars of 100 beats | accepted | 0.40 GB | 0.16 s |
 * | Guitar Pro 3 to 5: 64 tracks of 20 bars of 100 beats, each beat a distinct tempo | accepted | 0.42 GB | 1.07 s |
 * | Guitar Pro 3 to 5: 2 MB of notes with 240-point bends | accepted | 0.28 GB | 0.04 s |
 * | MusicXML: one part of 64 staves and 3,100 bars (276 KB) | accepted | 0.75 GB | 0.35 s |
 * | MusicXML: 1 MB of notes in measures of 8,000, of 64 voices, of grace runs, of lyrics | accepted | 0.14 to 0.20 GB | 0.06 to 0.11 s |
 * | MusicXML: 1 MB of links, directions, harmonies, tuplets, bends or unpitched instruments | accepted | 0.17 to 0.26 GB | 0.05 to 0.23 s |
 * | MusicXML: one measure of 8,000 notes under 1,200 overlapping wavy lines | accepted | 0.22 GB | 0.17 s |
 * | MusicXML: the same under 2,000 wavy lines | too-complex (link-walk cap) | 0.18 GB | 0.16 s |
 * | alphaTex: 24 shapes filled to 64 KB | accepted or refused | 0.20 GB at most | 0.06 s at most |
 *
 * These are the inputs tried, not a bound on every input. The checks bound families of
 * constructs by structure (list sizes, name lengths, per-beat payloads times references) and
 * bound alphaTab's per-note lookups and link walks by work budgets, rather than one construct
 * at a time, but alphaTab's parse still allocates before the guard sees each object, its code
 * paths are not all audited for cost, memory exhaustion cannot be caught, and the figures
 * scale with the machine. Hosts importing untrusted files must run this in a worker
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
