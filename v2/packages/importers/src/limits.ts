/**
 * Structural caps on untrusted score files, the per-format size caps, the pre-scans that
 * apply them before alphaTab builds a model, option validation and file-text sanitising
 * (03 section 4 rule 5). Knows nothing about alphaTab.
 *
 * Containment model. The pre-scans do not parse the formats' grammars. Each bounds what a
 * file of its size could expand to from facts that hold for every input: a beat, bar, voice,
 * staff or track needs at least one character; an alphaTex beat multiplier is the only
 * construct that repeats content; MusicXML structure is read with a tokenizer that follows
 * alphaTab's own XML reader; a Guitar Pro 3 to 5 header is read field by field. They stop
 * the known amplifications cheaply. The adapter adds a guard that counts every model object
 * alphaTab adds while it parses (see `adapter.ts`), and checks the finished model again.
 * None of this is a sandbox: alphaTab's parse still allocates in proportion to the input,
 * and memory exhaustion cannot be caught, so a host importing untrusted files runs
 * `importScore` in a worker with a heap limit and a wall-clock kill (see `importScore`).
 */

/**
 * Most bars a track may have: 10,000, the same as `@gt/score`'s bar cap, so an import never
 * builds a score the engine refuses.
 */
export const MAX_BARS = 10_000;

/** Most tracks (one per alphaTab staff) a score may have. */
export const MAX_TRACKS = 64;

/**
 * Most track-bars (tracks x bars) a score may have: the conversion cost is per stave per
 * master bar, even for an empty stave, so this bounds it (64 tracks of 3,125 bars, or 20 of
 * 10,000). alphaTex and MusicXML voices count here too: each voice of each bar is one more.
 */
export const MAX_TRACK_BARS = 200_000;

/** Most notes across all tracks: 200,000 (alphaTab spends about 4 KB per note and beat). */
export const MAX_NOTES = 200_000;

/** Most beats (rests and alphaTab's placeholder beats included) across all tracks. */
export const MAX_BEATS = 200_000;

/** Largest alphaTex beat multiplier (`3.3.4*N`) accepted. */
export const MAX_MULTIPLIER = 1_000;

/** Size cap of an alphaTex file: 64 KB (hand-written alphaTex is a few KB). */
export const MAX_ALPHATEX_BYTES = 64 * 1024;

/** Size cap of an uncompressed MusicXML file, and of the MusicXML text inside an `.mxl`: 4 MB. */
export const MAX_MUSICXML_BYTES = 4 * 1024 * 1024;

/**
 * Longest `score.gpif` text (Guitar Pro 6 to 8) alphaTab may parse, in characters: 16 M. Its
 * XML tree costs about 40 bytes per character; a 1,858-file real corpus peaked at 9.0 M.
 */
export const MAX_GPIF_CHARS = 16 * 1024 * 1024;

/** Size cap of a Guitar Pro 3 to 5 file: 2 MB (real files are well under 1 MB). */
export const MAX_GP3TO5_BYTES = 2 * 1024 * 1024;

/** Most issues a report lists; past it the last entry is a summary (see `buildReport`). */
export const MAX_ISSUES = 1_000;

/** Longest name, title, section or beat text kept from a file, in code points. */
export const MAX_TEXT_CODE_POINTS = 200;

/** Longest track name quoted inside an issue message, in code points. */
export const MAX_MESSAGE_NAME_CODE_POINTS = 60;

/** Outcome of a structural check: `null` when within the caps, otherwise why not. */
export type CapFailure = { reason: "too-complex"; message: string } | null;

/**
 * Checks the shape of a score against the caps: `staves` tracks, `bars` master bars and
 * their product.
 */
export function checkShape(staves: number, bars: number, what: string): CapFailure {
  if (bars > MAX_BARS) return tooComplex(`${what} ${bars} bars, more than the ${MAX_BARS}-bar cap`);
  if (staves > MAX_TRACKS) return tooComplex(`${what} ${staves} tracks, more than the ${MAX_TRACKS}-track cap`);
  if (staves * bars > MAX_TRACK_BARS) {
    return tooComplex(`${what} ${staves} tracks of ${bars} bars, more than the ${MAX_TRACK_BARS} track-bar cap`);
  }
  return null;
}

export function tooComplex(message: string): CapFailure {
  return { reason: "too-complex", message };
}

// ---------------------------------------------------------------------------
// alphaTex
// ---------------------------------------------------------------------------

/**
 * Grammar-free bound of what alphaTex text can expand to. With `size` the text length:
 *
 * - Without multipliers every beat, note, bar, voice, staff and track needs at least one
 *   character, so each count is at most `size`.
 * - A beat multiplier `*N` repeats one beat N times. Every `*` outside comments and strings
 *   (found by the same comment and string rules as alphaTab's lexer, including its
 *   whitespace and comments between `*` and the number) is charged N times the characters
 *   since the second `*` before it, or since the start: a beat takes at most two
 *   multipliers (before and after its effects, the second one wins), so the beat repeated
 *   lies in that stretch and has at most that many notes. Any N above
 *   {@link MAX_MULTIPLIER}, or `size` plus the charges above {@link MAX_BEATS} (beats and
 *   notes alike), is `too-complex`.
 * - Bars are at most `size`, and every bar of every track, staff and voice costs one: each
 *   `\track`, `\staff` and `\voice` (any case, counted anywhere, comments and strings
 *   included) can add one more, so track-bars are at most `size` times (that count + 1),
 *   which must not exceed {@link MAX_TRACK_BARS}.
 *
 * Bars alone are not checked against {@link MAX_BARS} here (a 64 KB file can hold more
 * bar lines than that); the guard and the model check apply it. Linear in the size.
 */
export function prescanAlphaTex(text: string): CapFailure {
  const size = text.length;
  const structural = countStructuralTags(text);
  const trackBars = size * (structural + 1);
  if (trackBars > MAX_TRACK_BARS) {
    return tooComplex(
      `the alphaTex text could hold up to ${trackBars} track-bars (${size} characters, ${structural} track, staff and voice tags), more than the ${MAX_TRACK_BARS} track-bar cap`,
    );
  }
  const multipliers = multiplierCharge(text);
  if (multipliers.largest > MAX_MULTIPLIER) {
    return tooComplex(`the alphaTex text has a beat multiplier above ${MAX_MULTIPLIER}`);
  }
  const beats = size + multipliers.charge;
  if (beats > MAX_BEATS) {
    const amount = Number.isFinite(beats) ? `up to ${beats}` : `more than ${MAX_BEATS}`;
    return tooComplex(`the alphaTex text could expand to ${amount} beats or notes, more than the ${MAX_BEATS} cap`);
  }
  return null;
}

/** `\track`, `\staff` and `\voice` (any case) anywhere in the text. */
function countStructuralTags(text: string): number {
  let count = 0;
  for (let i = text.indexOf("\\"); i >= 0; i = text.indexOf("\\", i + 1)) {
    const word = text.slice(i + 1, i + 6).toLowerCase();
    if (word === "track" || word === "staff" || word === "voice") count++;
  }
  return count;
}

/** Characters alphaTab's lexer treats as whitespace. */
function isTexWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0b;
}

/** Characters that end an alphaTex identifier or number (alphaTab's terminal tokens; `-` is not one). */
const TEX_TERMINALS = new Set([0x2f, 0x22, 0x27, 0x2e, 0x3a, 0x28, 0x29, 0x7b, 0x7d, 0x7c, 0x2a, 0x40, 0x5c, 0x09, 0x0a, 0x0b, 0x0d, 0x20]);

/** Position after a comment starting at `at` (a `/`), or -1 when `/` starts no comment (a lexer error). */
function skipTexComment(text: string, at: number): number {
  const next = text.charCodeAt(at + 1);
  if (next === 0x2f) {
    const end = text.indexOf("\n", at + 2);
    return end < 0 ? text.length : end;
  }
  if (next === 0x2a) {
    // alphaTab checks the opening `*` itself, so `/*/` is a complete comment.
    const end = text.indexOf("*/", at + 1);
    return end < 0 ? text.length : end + 2;
  }
  return -1;
}

/** Position after a string starting at `at` (a quote), or -1 on a lexer error (bad escape, unterminated). */
function skipTexString(text: string, at: number): number {
  const quote = text.charCodeAt(at);
  let i = at + 1;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === quote) return i + 1;
    if (c === 0x5c) {
      const e = text.charCodeAt(i + 1);
      if (e === 0x75) {
        // Four code points (alphaTab's lexer reads code points, not UTF-16 units).
        let end = i + 2;
        for (let k = 0; k < 4; k++) {
          if (end >= text.length) return -1;
          const unit = text.charCodeAt(end);
          end += unit >= 0xd800 && unit <= 0xdbff && end + 1 < text.length && (text.charCodeAt(end + 1) & 0xfc00) === 0xdc00 ? 2 : 1;
        }
        if (Number.isNaN(Number.parseInt(text.slice(i + 2, end), 16))) return -1;
        i = end;
        continue;
      }
      if (e === 0x5c || e === quote || e === 0x52 || e === 0x72 || e === 0x4e || e === 0x6e || e === 0x54 || e === 0x74) {
        i += 2;
        continue;
      }
      return -1;
    }
    i++;
  }
  return -1;
}

/**
 * The value of the number token after a `*` at `at`, skipping whitespace and comments as
 * alphaTab's lexer does; `null` when the next token is not a number (alphaTab then reports a
 * missing multiplier value and builds no model).
 */
function multiplierValueAfter(text: string, at: number): number | null {
  let i = at + 1;
  for (;;) {
    const c = text.charCodeAt(i);
    if (isTexWhitespace(c)) {
      i++;
      continue;
    }
    if (c === 0x2f) {
      const after = skipTexComment(text, i);
      if (after < 0) return null;
      i = after;
      continue;
    }
    break;
  }
  let negative = false;
  if (text.charCodeAt(i) === 0x2d) {
    negative = true;
    i++;
  }
  let value = 0;
  let digits = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c < 0x30 || c > 0x39) break;
    value = Math.min(value * 10 + (c - 0x30), Number.MAX_SAFE_INTEGER);
    digits++;
    i++;
  }
  if (digits === 0) return null;
  // A digit run followed by an identifier character is an identifier, not a number.
  if (i < text.length && !TEX_TERMINALS.has(text.charCodeAt(i))) return null;
  return negative ? -value : value;
}

/** Sum of the multiplier charges (see {@link prescanAlphaTex}) and the largest multiplier. */
function multiplierCharge(text: string): { charge: number; largest: number } {
  let charge = 0;
  let largest = 0;
  let previous = 0;
  let beforePrevious = 0;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === 0x2f) {
      const after = skipTexComment(text, i);
      if (after < 0) break; // a lexer error: alphaTab builds no model
      i = after;
      continue;
    }
    if (c === 0x22 || c === 0x27) {
      const after = skipTexString(text, i);
      if (after < 0) break;
      i = after;
      continue;
    }
    if (c === 0x2a) {
      const n = multiplierValueAfter(text, i);
      if (n === null) break; // a missing multiplier value: alphaTab builds no model
      if (n > largest) largest = n;
      if (n > MAX_MULTIPLIER) return { charge, largest };
      if (n > 1) charge += n * (i - beforePrevious);
      if (charge > MAX_BEATS) return { charge, largest };
      beforePrevious = previous;
      previous = i;
    }
    i++;
  }
  return { charge, largest };
}

// ---------------------------------------------------------------------------
// MusicXML
// ---------------------------------------------------------------------------

/**
 * Bounds of MusicXML text read without building a tree: a tokenizer that follows alphaTab's
 * XML reader (comments end at the first `-->`, processing instructions at `?>`, CDATA at
 * `]]>`, the doctype at the first `>` outside `[...]`, attribute values are quoted and may
 * hold `<`), so comments, CDATA, processing instructions and the doctype are stripped before
 * counting and cannot hide or fake elements. Element names match with or without a
 * namespace prefix (alphaTab ignores prefixed ones, so that can only over-count).
 *
 * - Parts and bars: `part` children of the root and their `measure` children (partwise),
 *   and `measure` children of the root and their `part` children (timewise), both read
 *   whatever the root is; tracks are the most parts (or `score-part` declarations), bars
 *   the most measures, checked by {@link checkShape}.
 * - Staves: the largest `<staves>` or `<staff>` value (a part with N staves is N tracks):
 *   above {@link MAX_TRACKS} is `too-complex`, and it multiplies the track-bars.
 * - Voices: alphaTab gives every bar of a stave a slot for each distinct `<voice>` value of
 *   that stave, so the distinct values (a value with markup or references inside counts as
 *   new each time) times the track-bars must stay within {@link MAX_BEATS}.
 *
 * Text longer than {@link MAX_MUSICXML_BYTES} characters is `too-complex` (this check also
 * runs on the MusicXML inside an `.mxl`). Linear in the length.
 */
export function prescanMusicXml(xml: string): CapFailure {
  if (xml.length > MAX_MUSICXML_BYTES) {
    return tooComplex(`the MusicXML text is ${xml.length} characters, more than the ${MAX_MUSICXML_BYTES} cap`);
  }
  const s = scanMusicXml(xml);
  if (s.complexValue) return tooComplex("a MusicXML staves or staff value holds markup or references");
  if (s.staves > MAX_TRACKS) return tooComplex(`a MusicXML part declares ${s.staves} staves, more than the ${MAX_TRACKS}-track cap`);
  const shape = checkShape(s.parts, s.bars, "the MusicXML declares up to");
  if (shape !== null) return shape;
  const trackBars = s.parts * s.staves * s.bars;
  if (trackBars > MAX_TRACK_BARS) {
    return tooComplex(`the MusicXML declares up to ${trackBars} track-bars, more than the ${MAX_TRACK_BARS} track-bar cap`);
  }
  if (s.voices * trackBars > MAX_BEATS) {
    return tooComplex(`the MusicXML declares ${s.voices} distinct voices over ${trackBars} track-bars, more than the ${MAX_BEATS}-beat cap`);
  }
  return null;
}

interface MusicXmlStats {
  parts: number;
  bars: number;
  staves: number;
  voices: number;
  complexValue: boolean;
}

/** An open `<voice>`, `<staves>` or `<staff>` element whose text is being collected. */
interface ValueElement {
  kind: "voice" | "staves" | "staff";
  text: string;
  /** Holds a child element or a reference, so its text cannot be compared as written. */
  complex: boolean;
}

function localName(name: string): string {
  return name.slice(name.lastIndexOf(":") + 1);
}

function isXmlWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
}

function isXmlNameEnd(c: number): boolean {
  return isXmlWhitespace(c) || c === 0x3e || c === 0x2f || c === 0x3d || c === 0x3c;
}

/** Most distinct voices tracked before the count stops mattering (any more fails the check). */
const VOICE_COUNT_STOP = MAX_BEATS + 1;

function scanMusicXml(xml: string): MusicXmlStats {
  const n = xml.length;
  const stack: string[] = [];
  const values: (ValueElement | null)[] = [];
  /** Stack indexes of the open value elements, innermost last. */
  const valueDepths: number[] = [];
  let openValue = -1;
  const voiceSet = new Set<string>();
  let uniqueVoices = 0;
  let staves = 1;
  let complexValue = false;
  let rootParts = 0;
  let measuresInPart = 0;
  let maxMeasuresInPart = 0;
  let rootMeasures = 0;
  let partsInMeasure = 0;
  let maxPartsInMeasure = 0;
  let scoreParts = 0;

  const finishValue = (v: ValueElement): void => {
    if (v.kind === "voice") {
      if (v.complex) uniqueVoices++;
      else if (voiceSet.size < VOICE_COUNT_STOP) voiceSet.add(v.text.trim());
      return;
    }
    if (v.complex) {
      complexValue = true;
      return;
    }
    const value = Number.parseInt(v.text, 10);
    if (Number.isFinite(value) && value > staves) staves = value;
  };

  let pos = n > 0 && xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  scan: while (pos < n) {
    if (xml.charCodeAt(pos) !== 0x3c) {
      // A run of character data: alphaTab keeps it trimmed, decoding references.
      let end = xml.indexOf("<", pos);
      if (end < 0) end = n;
      const v = openValue >= 0 ? values[openValue] : null;
      if (v && openValue === stack.length - 1) {
        const run = xml.slice(pos, end).trim();
        if (run.includes("&")) v.complex = true;
        v.text += run;
      }
      pos = end;
      continue;
    }
    const next = xml.charCodeAt(pos + 1);
    if (next === 0x2f) {
      // End tag: alphaTab requires it to match the open element, so the stack stays exact.
      let p = pos + 2;
      while (p < n && !isXmlNameEnd(xml.charCodeAt(p))) p++;
      const close = xml.indexOf(">", p);
      if (close < 0 || stack.length === 0) break;
      stack.pop();
      const v = values.pop();
      if (v) {
        finishValue(v);
        valueDepths.pop();
        openValue = valueDepths.length > 0 ? (valueDepths[valueDepths.length - 1] as number) : -1;
      }
      pos = close + 1;
      continue;
    }
    if (next === 0x3f) {
      const end = xml.indexOf("?>", pos + 2);
      if (end < 0) break;
      pos = end + 2;
      continue;
    }
    if (next === 0x21) {
      if (xml.startsWith("<!--", pos)) {
        const end = xml.indexOf("-->", pos + 4);
        if (end < 0) break;
        pos = end + 3;
      } else if (xml.startsWith("<![CDATA[", pos)) {
        const end = xml.indexOf("]]>", pos + 9);
        if (end < 0) break;
        const v = openValue >= 0 ? values[openValue] : null;
        if (v && openValue === stack.length - 1) v.text += xml.slice(pos + 9, end);
        pos = end + 3;
      } else if (xml.slice(pos, pos + 9).toUpperCase() === "<!DOCTYPE") {
        let p = pos + 9;
        let depth = 0;
        while (p < n) {
          const c = xml.charCodeAt(p);
          if (c === 0x5b) depth++;
          else if (c === 0x5d) depth--;
          else if (c === 0x3e && depth <= 0) break;
          p++;
        }
        if (p >= n) break;
        pos = p + 1;
      } else {
        break; // alphaTab rejects any other declaration
      }
      continue;
    }
    // Start tag.
    let p = pos + 1;
    while (p < n && !isXmlNameEnd(xml.charCodeAt(p))) p++;
    if (p === pos + 1) break;
    const name = localName(xml.slice(pos + 1, p));
    let selfClosing = false;
    for (;;) {
      while (p < n && isXmlWhitespace(xml.charCodeAt(p))) p++;
      if (p >= n) break scan;
      const c = xml.charCodeAt(p);
      if (c === 0x3e) {
        p++;
        break;
      }
      if (c === 0x2f) {
        if (xml.charCodeAt(p + 1) !== 0x3e) break scan;
        selfClosing = true;
        p += 2;
        break;
      }
      while (p < n && !isXmlNameEnd(xml.charCodeAt(p))) p++;
      while (p < n && isXmlWhitespace(xml.charCodeAt(p))) p++;
      if (xml.charCodeAt(p) !== 0x3d) break scan;
      p++;
      while (p < n && isXmlWhitespace(xml.charCodeAt(p))) p++;
      const quote = xml.charCodeAt(p);
      if (quote !== 0x22 && quote !== 0x27) break scan;
      const close = xml.indexOf(quote === 0x22 ? '"' : "'", p + 1);
      if (close < 0) break scan;
      p = close + 1;
    }
    pos = p;

    const depth = stack.length; // 0 for the root
    const parent = depth > 0 ? stack[depth - 1] : undefined;
    if (openValue >= 0) {
      const v = values[openValue];
      if (v) v.complex = true;
    }
    if (name === "part") {
      if (depth === 1) {
        rootParts++;
        measuresInPart = 0;
      } else if (depth === 2 && parent === "measure") {
        partsInMeasure++;
        if (partsInMeasure > maxPartsInMeasure) maxPartsInMeasure = partsInMeasure;
      }
    } else if (name === "measure") {
      if (depth === 1) {
        rootMeasures++;
        partsInMeasure = 0;
      } else if (depth === 2 && parent === "part") {
        measuresInPart++;
        if (measuresInPart > maxMeasuresInPart) maxMeasuresInPart = measuresInPart;
      }
    } else if (name === "score-part") {
      scoreParts++;
    }
    const kind = name === "voice" || name === "staves" || name === "staff" ? name : null;
    if (selfClosing) {
      if (kind !== null) finishValue({ kind, text: "", complex: false });
      continue;
    }
    stack.push(name);
    values.push(kind === null ? null : { kind, text: "", complex: false });
    if (kind !== null) {
      openValue = values.length - 1;
      valueDepths.push(openValue);
    }
  }

  return {
    parts: Math.max(rootParts, maxPartsInMeasure, scoreParts),
    bars: Math.max(maxMeasuresInPart, rootMeasures),
    staves,
    voices: Math.max(1, voiceSet.size + uniqueVoices),
    complexValue,
  };
}

// ---------------------------------------------------------------------------
// Guitar Pro 3 to 5
// ---------------------------------------------------------------------------

/** What a Guitar Pro 3 to 5 header declares, or that it could not be read to the counts. */
export type Gp3To5Header = { kind: "ok"; tracks: number; bars: number; version: number } | { kind: "truncated" };

/**
 * Reads a Guitar Pro 3 to 5 header up to its bar and track counts, field by field in the
 * order alphaTab's reader uses: the version string (a length byte and a 30-byte field), the
 * information strings (8, or 9 from version 5), the notice lines, the triplet feel (before
 * version 5), the lyrics (from version 4), 19 skipped bytes (from 5.10), the page setup and
 * tempo name (from version 5), the tempo, a flag (from 5.10), the key, the octave (from
 * version 4), the 64-channel MIDI table, the 19 direction markers and 4 skipped bytes (from
 * version 5), then the bar count and track count. Reading never goes past the end: a header
 * that ends early, or a string length alphaTab would refuse, is `truncated`.
 */
export function readGp3To5Header(bytes: Uint8Array): Gp3To5Header {
  let p = 0;
  let ok = true;
  const need = (count: number): boolean => {
    if (!ok || count < 0 || p + count > bytes.length) ok = false;
    return ok;
  };
  const skip = (count: number): void => {
    if (need(count)) p += count;
  };
  const byte = (): number => (need(1) ? (bytes[p++] as number) : 0);
  const int16 = (): number => {
    if (!need(2)) return 0;
    const v = ((bytes[p] as number) | ((bytes[p + 1] as number) << 8)) << 16 >> 16;
    p += 2;
    return v;
  };
  const int32 = (): number => {
    if (!need(4)) return 0;
    const v = (bytes[p] as number) | ((bytes[p + 1] as number) << 8) | ((bytes[p + 2] as number) << 16) | ((bytes[p + 3] as number) << 24);
    p += 4;
    return v;
  };
  // gpReadStringIntUnused: 4 unused bytes, a length byte, the bytes.
  const stringIntUnused = (): void => {
    skip(4);
    skip(byte());
  };
  // gpReadStringInt: an int32 length, the bytes (a negative length makes alphaTab throw).
  const stringInt = (): void => {
    skip(int32());
  };
  // gpReadStringIntByte: an int32 length plus one, a skipped byte, the bytes.
  const stringIntByte = (): void => {
    const length = int32() - 1;
    skip(1);
    skip(length);
  };

  const versionLength = byte();
  if (!need(30)) return { kind: "truncated" };
  let version = "";
  for (let k = 0; k < Math.min(versionLength, 30); k++) version += String.fromCharCode(bytes[p + k] as number);
  p += 30;
  const prefix = "FICHIER GUITAR PRO ";
  if (!version.startsWith(prefix)) return { kind: "truncated" };
  const digits = version.slice(prefix.length + 1);
  const dot = digits.indexOf(".");
  const v = dot < 0 ? Number.NaN : 100 * Number.parseInt(digits.slice(0, dot), 10) + Number.parseInt(digits.slice(dot + 1), 10);

  for (let k = 0; k < (v >= 500 ? 9 : 8); k++) stringIntUnused();
  const noticeLines = int32();
  if (noticeLines > 1000) return { kind: "truncated" };
  for (let k = 0; k < noticeLines && ok; k++) stringIntUnused();
  if (v < 500) skip(1);
  if (v >= 400) {
    skip(4);
    for (let k = 0; k < 5; k++) {
      skip(4);
      stringInt();
    }
  }
  if (v >= 510) skip(19);
  if (v >= 500) {
    skip(28);
    int16();
    for (let k = 0; k < 10; k++) stringIntByte();
    stringIntByte();
  }
  skip(4);
  if (v >= 510) skip(1);
  skip(4);
  if (v >= 400) skip(1);
  skip(64 * 12);
  if (v >= 500) skip(19 * 2 + 4);
  const bars = int32();
  const tracks = int32();
  return ok ? { kind: "ok", tracks: Math.max(0, tracks), bars: Math.max(0, bars), version: v } : { kind: "truncated" };
}

/**
 * Applies the caps to a Guitar Pro 3 to 5 header before alphaTab parses the file: more than
 * {@link MAX_TRACKS} tracks, more than {@link MAX_BARS} bars or more than
 * {@link MAX_TRACK_BARS} track-bars is `too-complex`. Beats per bar are bounded by the 2 MB
 * size cap (each beat takes at least 3 bytes) and the adapter's guard.
 */
export function prescanGp3To5(header: { tracks: number; bars: number }): CapFailure {
  return checkShape(header.tracks, header.bars, "the Guitar Pro header declares");
}

// ---------------------------------------------------------------------------
// Options and text
// ---------------------------------------------------------------------------

/** Index of an ASCII string in bytes, or -1. */
export function indexOfAscii(bytes: Uint8Array, ascii: string): number {
  const first = ascii.charCodeAt(0);
  let i = bytes.indexOf(first);
  while (i >= 0 && i + ascii.length <= bytes.length) {
    let k = 1;
    while (k < ascii.length && bytes[i + k] === ascii.charCodeAt(k)) k++;
    if (k === ascii.length) return i;
    i = bytes.indexOf(first, i + 1);
  }
  return -1;
}

/**
 * A caller-supplied cap: used when it is a finite number above 0, otherwise the default
 * (`NaN`, negative, zero, infinite or a non-number would disable or break the cap).
 */
export function positiveOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Characters removed from file text: control characters (C0, DEL, C1, including tab and line
 * breaks), invisible format characters (category Cf: zero-width spaces and joiners, the
 * left-to-right and right-to-left marks, the Arabic letter mark, bidirectional embeddings,
 * overrides and isolates, the byte-order mark, tag characters), the line and paragraph
 * separators, lone surrogates and noncharacters.
 */
const REMOVED = /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Noncharacter_Code_Point}]$/u;

/**
 * Text from a file made safe to store and show: the characters described by `REMOVED` are
 * dropped, then the result is cut to `max` code points (never inside a surrogate pair).
 * Stops reading once `max` code points are kept, so a huge string costs no more than its
 * first stretch of kept text. A non-string gives `""`.
 */
export function sanitiseText(text: unknown, max = MAX_TEXT_CODE_POINTS): string {
  if (typeof text !== "string") return "";
  let out = "";
  let kept = 0;
  for (const ch of text) {
    if (REMOVED.test(ch)) continue;
    if (kept === max) break;
    out += ch;
    kept++;
  }
  return out;
}

/** A (sanitised) name for an issue message: at most 60 code points, `...` marking a cut. */
export function nameForMessage(name: string): string {
  const cps = Array.from(name.slice(0, MAX_MESSAGE_NAME_CODE_POINTS * 2 + 2));
  return cps.length > MAX_MESSAGE_NAME_CODE_POINTS ? `${cps.slice(0, MAX_MESSAGE_NAME_CODE_POINTS).join("")}...` : name;
}
