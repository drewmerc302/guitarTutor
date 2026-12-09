/**
 * Format detection from magic bytes, with the filename as a hint (03 section 4).
 */

import type { DetectFormatFailure, Result, ScoreFormat } from "@gt/contracts";
import { readZipDirectory } from "./zip.js";

/** Extensions that mark alphaTex text. */
const ALPHATEX_EXTENSIONS = new Set(["atex", "alphatex", "tex"]);

/**
 * Detects a score file's format from its bytes; `filename` is only a hint for containers
 * whose contents cannot be told apart from the first bytes (a truncated `.gp` zip) and for
 * alphaTex, which has no magic number.
 *
 * - `%PDF-` is `pdf` (recognised, not importable in v1).
 * - `FICHIER GUITAR PRO v3`/`v4`/`v5` after a length byte is `gp3`/`gp4`/`gp5`.
 * - `BCFZ` or `BCFS` is `gpx`.
 * - A zip whose central directory lists an entry named `Content/score.gpif` is `gp`; one
 *   listing `META-INF/container.xml` is compressed `musicxml`. Only entry names count, never
 *   entry contents. Otherwise (no such entry, or a directory that is missing, damaged or past
 *   the zip caps) a `.gp` or `.mxl` name decides, and `importScore` then reports the
 *   directory as `corrupt-file` or `too-complex`.
 * - Text must pass the strict UTF-8 decoder (`decodeUtf8Text`); anything else is
 *   unrecognised.
 * - Text whose first content, after whitespace, the XML declaration, processing
 *   instructions, comments and the doctype, is a `<score-partwise` or `<score-timewise`
 *   start tag is `musicxml`. A marker anywhere else (a comment, a string) does not count.
 * - Other XML (text starting with markup) is unrecognised, whatever its name.
 * - Other text with an alphaTex extension, or starting like alphaTex (a `\` metadata tag, a
 *   comment, a chord in parentheses, a rest or a `fret.string` note), is `alphatex`.
 *
 * Anything else fails with `unrecognised-format`. The import then runs only the importer of
 * the detected format, never a fallback through the others.
 * @public
 */
export function detectFormat(bytes: Uint8Array, filename?: string): Result<ScoreFormat, DetectFormatFailure> {
  const ext = extensionOf(filename);
  if (startsWith(bytes, 0, "%PDF-")) return ok("pdf");
  const gp = guitarProVersion(bytes);
  if (gp !== null) return ok(gp);
  if (startsWith(bytes, 0, "BCFZ") || startsWith(bytes, 0, "BCFS")) return ok("gpx");
  if (startsWith(bytes, 0, "PK\u0003\u0004")) {
    const dir = readZipDirectory(bytes, false);
    if (dir.kind === "ok") {
      if (dir.entries.some((e) => e.name === "Content/score.gpif")) return ok("gp");
      if (dir.entries.some((e) => e.name === "META-INF/container.xml")) return ok("musicxml");
    }
    if (ext === "gp") return ok("gp");
    if (ext === "mxl") return ok("musicxml");
    return unrecognised();
  }
  const text = decodeUtf8Text(bytes);
  if (text === null) return unrecognised();
  const root = xmlRootName(text);
  if (root === "score-partwise" || root === "score-timewise") return ok("musicxml");
  if (root !== null) return unrecognised();
  if (text.trim().length > 0 && (ALPHATEX_EXTENSIONS.has(ext) || looksLikeAlphaTex(text))) return ok("alphatex");
  return unrecognised();
}

function isXmlSpace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
}

/**
 * The name of the first start tag of text that begins with markup, after whitespace, the
 * XML declaration and processing instructions (`<?...?>`), comments and the doctype
 * (brackets nest, as alphaTab reads it); `""` when markup begins the text but no start tag
 * follows it; `null` when the text does not begin with markup.
 */
function xmlRootName(text: string): string | null {
  let i = 0;
  let sawMarkup = false;
  for (;;) {
    while (i < text.length && isXmlSpace(text.charCodeAt(i))) i++;
    if (text.charCodeAt(i) !== 0x3c) return sawMarkup ? "" : null;
    sawMarkup = true;
    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end < 0) return "";
      i = end + 2;
    } else if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) return "";
      i = end + 3;
    } else if (text.slice(i, i + 9).toUpperCase() === "<!DOCTYPE") {
      let depth = 0;
      i += 9;
      while (i < text.length) {
        const c = text.charCodeAt(i);
        if (c === 0x5b) depth++;
        else if (c === 0x5d) depth--;
        else if (c === 0x3e && depth <= 0) break;
        i++;
      }
      if (i >= text.length) return "";
      i++;
    } else {
      let end = i + 1;
      for (; end < text.length; end++) {
        const c = text.charCodeAt(end);
        if (isXmlSpace(c) || c === 0x3e || c === 0x2f || c === 0x3d || c === 0x3c) break;
      }
      return text.slice(i + 1, end);
    }
  }
}

function ok(format: ScoreFormat): Result<ScoreFormat, DetectFormatFailure> {
  return { ok: true, value: format };
}

function unrecognised(): Result<ScoreFormat, DetectFormatFailure> {
  return { ok: false, reason: "unrecognised-format", message: "the bytes are not a known score format" };
}

function extensionOf(filename: string | undefined): string {
  if (filename === undefined) return "";
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? "" : filename.slice(dot + 1).toLowerCase();
}

function startsWith(bytes: Uint8Array, at: number, ascii: string): boolean {
  if (bytes.length < at + ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[at + i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
}

/** GP3 to GP5 open with a length byte and `FICHIER GUITAR PRO vN.NN`. */
function guitarProVersion(bytes: Uint8Array): "gp3" | "gp4" | "gp5" | null {
  const prefix = "FICHIER GUITAR PRO v";
  if (!startsWith(bytes, 1, prefix)) return null;
  const major = bytes[1 + prefix.length];
  if (major === 0x33) return "gp3";
  if (major === 0x34) return "gp4";
  if (major === 0x35) return "gp5";
  return null;
}

function looksLikeAlphaTex(text: string): boolean {
  const t = text.trimStart();
  return /^(?:\\[A-Za-z]|\/\/|\/\*|\(|r[\s.]|-?[0-9]+\.[0-9]+|x\.[0-9]+)/u.test(t);
}

/**
 * Strict UTF-8 decode of bytes that should be text: returns `null` on any malformed
 * sequence, an overlong form, a surrogate, a code point above U+10FFFF, a C0 control
 * character other than tab, line feed and carriage return, DEL (U+007F), or a Unicode
 * noncharacter (U+FDD0 to U+FDEF, and U+xFFFE and U+xFFFF in every plane). A leading
 * byte-order mark is dropped.
 *
 * C1 controls (U+0080 to U+009F) are accepted on purpose: XML 1.0 allows them in MusicXML
 * text, and a stray one (text once decoded as Latin-1) should not make a whole file
 * unreadable. They never reach the score: every name and text taken from a file goes
 * through `sanitiseText`, which removes them.
 */
export function decodeUtf8Text(bytes: Uint8Array): string | null {
  const units: number[] = [];
  const chunks: string[] = [];
  const flush = (): void => {
    if (units.length > 0) {
      chunks.push(String.fromCharCode(...units));
      units.length = 0;
    }
  };
  let i = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length) {
    const b0 = bytes[i] as number;
    let cp: number;
    let len: number;
    if (b0 < 0x80) {
      cp = b0;
      len = 1;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      cp = b0 & 0x1f;
      len = 2;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      cp = b0 & 0x0f;
      len = 3;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      cp = b0 & 0x07;
      len = 4;
    } else {
      return null;
    }
    if (i + len > bytes.length) return null;
    for (let k = 1; k < len; k++) {
      const b = bytes[i + k] as number;
      if ((b & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (b & 0x3f);
    }
    if (len === 3 && (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff))) return null;
    if (len === 4 && (cp < 0x10000 || cp > 0x10ffff)) return null;
    if (cp < 0x20 && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) return null;
    if (cp === 0x7f) return null;
    if ((cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe) return null;
    if (cp >= 0x10000) {
      const v = cp - 0x10000;
      units.push(0xd800 | (v >> 10), 0xdc00 | (v & 0x3ff));
    } else {
      units.push(cp);
    }
    if (units.length >= 8192) flush();
    i += len;
  }
  flush();
  return chunks.join("");
}
