/**
 * `importScore`: input and option checks, size cap, format detection, then the alphaTab
 * adapter (03 section 4).
 */

import type { ImportOptions, ImportResult } from "@gt/contracts";
import { DEFAULT_TIME_BUDGET_MS, importBytes } from "./adapter.js";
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
 * - The size cap (`maxBytes`, default 20 MB) is checked before any parsing.
 * - `maxBytes` and `timeBudgetMs` are used only when they are finite numbers above 0;
 *   anything else (`NaN`, negative, zero, infinite) falls back to the default.
 * - Structural caps run before alphaTab parses where that is cheap: a zip's central
 *   directory (at most 10,000 entries, 64 MB declared once decompressed, no entry above
 *   200 to 1), a GPX container's declared size (64 MB), and a token pre-scan of alphaTex and
 *   MusicXML text (at most 10,000 bars per track, 64 tracks, 200,000 track-bars). After
 *   alphaTab parses, the same bar and track caps and a 500,000-note cap are applied to its
 *   model before conversion. Any of them failing is `too-complex`.
 * - The time budget (`timeBudgetMs`, default 5 s) is enforced only when `clock` is given:
 *   before and after alphaTab parses, before each track and each bar is converted, and
 *   before the report and validation. alphaTab's own parse is synchronous and cannot be
 *   interrupted. A clock that returns a non-finite value counts as a spent budget
 *   (`import-timeout`).
 * - File content is never evaluated, failures never carry file bytes, names and texts taken
 *   from the file are sanitised (control and bidirectional override characters removed, at
 *   most 200 code points), and alphaTab's logging is silenced.
 *
 * Never throws a JavaScript exception: every failure is a typed `{ ok: false, reason }`. The
 * caps bound the importer's own work but cannot bound alphaTab's parse or a crafted file
 * whose declared sizes lie, and memory exhaustion is not catchable: hosts importing untrusted
 * files must run this in a worker with its own memory limit (contracts `ImportOptions`).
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
    return importBytes(bytes, detected.value, { ...opts, maxBytes, timeBudgetMs }, startedAt);
  } catch {
    return { ok: false, reason: "corrupt-file", message: "the file could not be imported" };
  }
}
