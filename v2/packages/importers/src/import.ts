/**
 * `importScore`: size cap, format detection, then the alphaTab adapter (03 section 4).
 */

import type { ImportOptions, ImportResult } from "@gt/contracts";
import { importBytes } from "./adapter.js";
import { detectFormat } from "./detect.js";

/** Default size cap: 20 MB (03 section 4 rule 5). */
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * Imports a score file (Guitar Pro 3 to 5, GPX, GP7 and later, MusicXML, alphaTex) into the
 * canonical `Score` plus an `ImportReport`.
 *
 * The bytes are untrusted: the size cap (`maxBytes`, default 20 MB) is checked before any
 * parsing; the time budget (`timeBudgetMs`, default 5 s) is enforced only when `clock` is
 * given, and only at boundaries (before and after alphaTab parses, and between tracks),
 * because alphaTab's parser is synchronous and cannot be interrupted. File content is never
 * evaluated, failures never carry file bytes, and alphaTab's logging is silenced. Never throws:
 * every failure is a typed `{ ok: false, reason }`.
 *
 * Failures: `file-too-large`, `unrecognised-format` (IM-6), `unsupported-format` (PDF),
 * `corrupt-file` (IM-13), `import-timeout`, `no-tracks`.
 * @public
 */
export function importScore(bytes: Uint8Array, opts: ImportOptions = {}): ImportResult {
  try {
    const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    if (bytes.length > maxBytes) {
      return { ok: false, reason: "file-too-large", message: `the file is ${bytes.length} bytes, over the ${maxBytes}-byte cap` };
    }
    const startedAt = opts.clock?.();
    const detected = detectFormat(bytes, opts.filename);
    if (!detected.ok) return { ok: false, reason: "unrecognised-format", message: "the bytes are not a known score format" };
    if (detected.value === "pdf") {
      return { ok: false, reason: "unsupported-format", message: "PDF is recognised but not importable in v1" };
    }
    return importBytes(bytes, detected.value, opts, startedAt);
  } catch {
    return { ok: false, reason: "corrupt-file", message: "the file could not be imported" };
  }
}
