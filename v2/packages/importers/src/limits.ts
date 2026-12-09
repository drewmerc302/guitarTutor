/**
 * Structural caps on untrusted score files, the cheap text pre-scans that apply them before
 * alphaTab builds a model, option validation and file-text sanitising (03 section 4 rule 5).
 * Knows nothing about alphaTab.
 *
 * The caps bound the work the importer does on a hostile file; they are not a sandbox. The
 * pre-scans count tokens without parsing, so a declared count can be wrong in either
 * direction for a crafted file, and alphaTab's own parse is not otherwise capped. The real
 * containment is the host: it runs `importScore` in a worker with a memory limit and
 * terminates it on overrun (contracts `ImportOptions`).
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
 * 10,000).
 */
export const MAX_TRACK_BARS = 200_000;

/** Most notes across all tracks. */
export const MAX_NOTES = 500_000;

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

/**
 * Upper bounds the tracks and bars of alphaTex text without parsing it, then applies
 * {@link checkShape}.
 *
 * - Bars: each `|` ends a bar, so a staff or voice has at most its `|` count plus one bars.
 *   Counting restarts at every `\track`, `\staff` and `\voice` tag, so a file with many
 *   tracks is not charged for their sum.
 * - Tracks (staves): each `\track` starts one track with at least one staff, and each
 *   `\staff` inside it adds at most one more; the text before the first `\track` counts as a
 *   track when there is no `\track` at all or when it holds bars or a `\staff`.
 *
 * - Notes: every note or beat needs at least one whitespace-separated token, except that a
 *   beat multiplier `*N` repeats its beat N times (`3.3.4*1000000` is 1,000,000 beats from
 *   13 bytes, which alphaTab expands while parsing). The bound is the token count plus, for
 *   each multiplier, N - 1 times the notes of the beat it repeats (the tokens of the
 *   parenthesised chord just before it, otherwise 1). Above {@link MAX_NOTES} it is
 *   `too-complex`.
 *
 * Tags, bar lines, tokens and multipliers inside strings and comments are counted too, so
 * the bounds can only be high, never low, for real files. Linear in the text length.
 */
export function prescanAlphaTex(text: string): CapFailure {
  const events = alphaTexEventBound(text);
  if (events > MAX_NOTES) {
    const amount = Number.isFinite(events) ? `up to ${events}` : `more than ${MAX_NOTES}`;
    return tooComplex(`the alphaTex text declares ${amount} notes and beats, more than the ${MAX_NOTES}-note cap`);
  }
  let pipes = 0;
  let maxPipes = 0;
  let tracks = 0;
  let staves = 0;
  let staffTags = 0;
  let leadingPipes = 0;
  let leadingStaffTags = 0;
  const closeTrack = (): void => {
    staves += Math.max(1, staffTags);
    staffTags = 0;
  };
  const closeSegment = (): void => {
    if (pipes > maxPipes) maxPipes = pipes;
    pipes = 0;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x7c) {
      pipes++;
      if (tracks === 0) leadingPipes++;
      continue;
    }
    if (c !== 0x5c) continue;
    const tag = tagAt(text, i + 1);
    if (tag === "track") {
      closeSegment();
      if (tracks > 0) closeTrack();
      else leadingStaffTags = staffTags;
      staffTags = 0;
      tracks++;
    } else if (tag === "staff") {
      closeSegment();
      staffTags++;
    } else if (tag === "voice") {
      closeSegment();
    }
  }
  closeSegment();
  if (tracks > 0) closeTrack();
  else leadingStaffTags = staffTags;
  if (tracks === 0 || leadingPipes > 0 || leadingStaffTags > 0) staves += Math.max(1, leadingStaffTags);
  return checkShape(staves, maxPipes + 1, "the alphaTex text declares up to");
}

/** Digits of a multiplier read before it counts as unbounded (beyond any cap). */
const MAX_MULTIPLIER_DIGITS = 9;

/** Upper bound of the notes and beats in alphaTex text (see {@link prescanAlphaTex}). */
function alphaTexEventBound(text: string): number {
  let tokens = 0;
  let inToken = false;
  let tokenClosesGroup = false;
  let openedAt = 0;
  let lastGroup = 1;
  let extra = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
      inToken = false;
      continue;
    }
    if (!inToken) {
      inToken = true;
      tokens++;
      tokenClosesGroup = false;
    }
    if (c === 0x28) {
      openedAt = tokens;
    } else if (c === 0x29) {
      lastGroup = Math.max(1, tokens - openedAt + 1);
      tokenClosesGroup = true;
    } else if (c === 0x2a) {
      let n = 0;
      let digits = 0;
      while (i + 1 < text.length && text.charCodeAt(i + 1) >= 0x30 && text.charCodeAt(i + 1) <= 0x39) {
        if (digits < MAX_MULTIPLIER_DIGITS) n = n * 10 + (text.charCodeAt(i + 1) - 0x30);
        else n = Number.POSITIVE_INFINITY;
        digits++;
        i++;
      }
      if (n > 1) extra += (n - 1) * (tokenClosesGroup ? lastGroup : 1);
      if (extra > MAX_NOTES) return Number.POSITIVE_INFINITY;
    }
  }
  return tokens + extra;
}

const TAG_LETTERS = /[A-Za-z]/u;

/** The lower-cased tag name after a backslash, when it is one of the three that matter. */
function tagAt(text: string, at: number): "track" | "staff" | "voice" | null {
  const word = text.slice(at, at + 5).toLowerCase();
  if (word !== "track" && word !== "staff" && word !== "voice") return null;
  const next = text.charAt(at + 5);
  return next !== "" && TAG_LETTERS.test(next) ? null : word;
}

/**
 * Upper bounds the parts and measures of uncompressed MusicXML bytes without parsing them,
 * then applies {@link checkShape}. Counts `<part` and `<measure` start tags (followed by a
 * space, tab, line break, `>` or `/`; `<part-list>`, `<measure-style>` and the like are not
 * counted). In `score-partwise` the bars are the most measures inside one part; in
 * `score-timewise` the parts are the most parts inside one measure. Works on the raw UTF-8
 * bytes (both tags are ASCII), so no second copy of a large file is made. Tags inside
 * comments or CDATA are counted too, so the bounds can only be high. Linear in the size.
 */
export function prescanMusicXml(bytes: Uint8Array): CapFailure {
  const timewise = indexOfAscii(bytes, "<score-timewise") >= 0;
  let parts = 0;
  let measures = 0;
  let measuresInPart = 0;
  let maxMeasuresInPart = 0;
  let partsInMeasure = 0;
  let maxPartsInMeasure = 0;
  let i = bytes.indexOf(0x3c);
  while (i >= 0) {
    if (isStartTag(bytes, i, "part")) {
      parts++;
      partsInMeasure++;
      if (partsInMeasure > maxPartsInMeasure) maxPartsInMeasure = partsInMeasure;
      measuresInPart = 0;
    } else if (isStartTag(bytes, i, "measure")) {
      measures++;
      measuresInPart++;
      if (measuresInPart > maxMeasuresInPart) maxMeasuresInPart = measuresInPart;
      partsInMeasure = 0;
    }
    i = bytes.indexOf(0x3c, i + 1);
  }
  const staves = timewise ? maxPartsInMeasure : parts;
  const bars = timewise ? measures : maxMeasuresInPart;
  return checkShape(staves, bars, "the MusicXML declares up to");
}

/** `<name` at `at`, followed by whitespace, `>` or `/`. */
function isStartTag(bytes: Uint8Array, at: number, name: string): boolean {
  if (at + name.length + 1 >= bytes.length) return false;
  for (let k = 0; k < name.length; k++) {
    if (bytes[at + 1 + k] !== name.charCodeAt(k)) return false;
  }
  const next = bytes[at + 1 + name.length];
  return next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d || next === 0x3e || next === 0x2f;
}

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
 * Text from a file made safe to store and show: C0 and C1 control characters (U+0000 to
 * U+001F, U+007F to U+009F, which includes tab and line breaks) and bidirectional embedding,
 * override and isolate characters (U+202A to U+202E, U+2066 to U+2069) are removed, then the
 * result is cut to `max` code points (never inside a surrogate pair). Stops reading once
 * `max` code points are kept, so a huge string costs no more than its first stretch of
 * kept text. A non-string gives `""`.
 */
export function sanitiseText(text: unknown, max = MAX_TEXT_CODE_POINTS): string {
  if (typeof text !== "string") return "";
  let out = "";
  let kept = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) {
      continue;
    }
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
