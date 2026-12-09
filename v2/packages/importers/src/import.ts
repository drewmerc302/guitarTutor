/**
 * `importScore`: input and option checks, size cap, format detection, then the alphaTab
 * adapter (03 section 4).
 */

import type { ImportOptions, ImportResult } from "@gt/contracts";
import { DEFAULT_TIME_BUDGET_MS, formatSizeCap, importBytes } from "./adapter.js";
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
 *   per detected format: alphaTex 64 KB, uncompressed MusicXML 4 MB, Guitar Pro 3 to 5
 *   2 MB. Past either is `file-too-large`.
 * - Detection is exact and only the detected format's alphaTab importer runs (never
 *   alphaTab's try-every-importer loader): zips by their entry names, Guitar Pro 3 to 5 and
 *   GPX by their magic, MusicXML only when its root element is `score-partwise` or
 *   `score-timewise`, alphaTex only as strict UTF-8 text.
 * - Grammar-free bounds come before alphaTab parses: alphaTex by its size and beat
 *   multipliers (any above 1,000 is refused); MusicXML by counting parts, measures, staves
 *   and voices outside comments, CDATA and processing instructions; Guitar Pro 3 to 5 by
 *   the track and bar counts in the header; a zip by its central directory (at most 1,000
 *   entries, none declaring more than 20 MiB, 64 MiB in all, no ratio above 200 to 1); GPX
 *   by its container's declared size (20 MiB).
 * - While alphaTab parses, a guard counts what it builds and stops it at the caps (10,000
 *   bars, 64 tracks, 200,000 track-bars, 200,000 beats, 200,000 notes), bounds what it
 *   decompresses to 256 MiB (each zip entry and GPX container to 20 MiB), applies the
 *   MusicXML bounds to compressed MusicXML and a 16 M-character cap to GPIF text before
 *   alphaTab builds the XML tree, and refuses a file that places one bar or voice twice.
 *   The same caps are applied to the finished model before conversion. Any of these is
 *   `too-complex`, as is alphaTab's own overflow error.
 * - The time budget (`timeBudgetMs`, default 5 s) is enforced only when `clock` is given:
 *   before and after alphaTab parses, before each track and each bar is converted, and
 *   before the report and validation. alphaTab's own parse is synchronous and cannot be
 *   interrupted. A clock that returns a non-finite value counts as a spent budget
 *   (`import-timeout`).
 * - File content is never evaluated, failures never carry file bytes, names and texts taken
 *   from the file are sanitised (control, format, separator, surrogate and noncharacter code
 *   points removed, at most 200 code points), and alphaTab's logging is silenced.
 *
 * Containment, measured on alphaTab 1.9.0 under Node (process peak RSS, which includes about
 * 90 MB of runtime): the worst inputs found within the caps peaked at 1.1 GB and 0.65 s (a
 * GP7 file whose GPIF holds 199,000 beats, accepted; a lying zip of 20 MiB entries plus a
 * 16 M-character GPIF, refused at 0.9 GB). alphaTex peaked at 0.2 GB, uncompressed MusicXML
 * at 0.8 GB, Guitar Pro 3 to 5 at 0.4 GB, GPX at 0.7 GB. These are measurements of the known
 * inputs, not a proof: the bounds stop every construct known to amplify, but alphaTab's
 * parse still allocates before the guard sees each object, and memory exhaustion is not
 * catchable. Hosts importing untrusted files must run this in a worker with a heap limit of
 * at least 2 GB (for example `--max-old-space-size=2048` or a Worker's `resourceLimits`)
 * and kill it after a wall-clock limit (10 s is ample: no measured input took over 1 s).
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
    const startedAt = opts.clock?.();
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
