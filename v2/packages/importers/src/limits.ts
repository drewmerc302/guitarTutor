/**
 * Structural caps on untrusted score files, the per-format size caps, the pre-scans that
 * apply them before alphaTab builds a model, option validation and file-text sanitising
 * (03 section 4 rule 5). Knows nothing about alphaTab.
 *
 * Containment model. The pre-scans do not parse the formats' grammars. Each bounds what a
 * file of its size could expand to from facts that hold for every input: a beat, bar, voice,
 * staff or track needs at least one character; an alphaTex beat multiplier is the only
 * construct that repeats content; MusicXML and GPIF structure is read with a tokenizer that
 * follows alphaTab's own XML reader; a Guitar Pro 3 to 5 header is read field by field.
 * Besides counts, the XML pre-scans check the numbers alphaTab trusts to size an array, bound
 * a loop or index an array (string, staff-line and lyric-line counts), cap the counts that
 * drive alphaTab's quadratic passes (voices, spans and wavy lines, grace notes, percussion
 * articulations), and bound families of constructs by structure rather than one at a time:
 * how many children of one name an element may hold, how long a name alphaTab uses as a
 * lookup key may be, and how many whammy elements a Guitar Pro 6 to 8 beat (copied once per
 * reference) may hold. The adapter adds a guard that counts every model object alphaTab adds
 * while it parses (bend and whammy points included), replaces alphaTab's per-note
 * articulation scan with an indexed lookup, bounds its MusicXML link pass and note-finishing
 * walks (see `adapter.ts`), and checks the finished model again. None of this is a sandbox: alphaTab's parse still
 * allocates in proportion to the input, and memory exhaustion cannot be caught, so a host
 * importing untrusted files runs `importScore` in a worker with a heap limit and a
 * wall-clock kill (see `importScore`).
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

/**
 * Size cap of an uncompressed MusicXML file, and of the MusicXML text inside an `.mxl`: 1 MB.
 * alphaTab's MusicXML reader has passes that are quadratic in counts a file controls (voices,
 * spans, grace notes; the pre-scan caps each), and this cap is the multiplier left on all of
 * them. Plain MusicXML guitar parts are far smaller; the real corpus holds no MusicXML files.
 */
export const MAX_MUSICXML_BYTES = 1024 * 1024;

/**
 * Longest `score.gpif` text (Guitar Pro 6 to 8) alphaTab may parse, in characters: 16 M. Its
 * XML tree costs about 40 bytes per character; a 1,858-file real corpus peaked at 9.0 M. Kept
 * at 16 M rather than raised: the tree is the largest allocation of a GP7 import, so a higher
 * cap raises the worst case one for one. alphaTab's own Guitar Pro 7 exporter writes about 700
 * characters per beat, so a file of more than about 23,000 such beats is refused (a false
 * refusal for a very long score; none in the corpus comes close).
 */
export const MAX_GPIF_CHARS = 16 * 1024 * 1024;

/**
 * Most strings (and staff lines) a stave or a chord diagram may declare: 16. alphaTab sizes
 * arrays and loops by these numbers straight from the file (MusicXML `staff-lines`,
 * `frame-strings`, `staff-tuning line`; GPIF `Diagram stringCount`), and a stave's string
 * count bounds the per-step cost of its hammer-on search. Real instruments have at most 10.
 */
export const MAX_STRINGS = 16;

/**
 * Most notes one beat may hold: 64. alphaTab has passes quadratic in a beat's notes (its
 * Guitar Pro 6 string assignment insertion-sorts them, and its percussion string fitting
 * scans the strings for each), so a file that puts tens of thousands of notes in one beat
 * spends seconds there before any other cap applies. A real beat holds at most one note per
 * string ({@link MAX_STRINGS} at most, 10 on real instruments) or, on a drum or keyboard
 * staff, a handful of simultaneous notes; 64 is four times the string cap.
 */
export const MAX_NOTES_PER_BEAT = 64;

/**
 * Most percussion articulations one GPIF track may list, under `Articulations` or under an
 * element's `Name` (alphaTab reads both): 256. For every percussion note alphaTab looks its
 * articulation up by scanning the track's list (building a string per entry), so notes times
 * listed articulations was the cost (40,000 articulations and 100,000 notes took 64 s); the
 * guard now replaces that scan with an indexed lookup, and this cap bounds the list itself.
 * alphaTab's own table of Guitar Pro 7 drum articulations, which its exporter writes for a
 * drum track, has 95 entries.
 */
export const MAX_GPIF_TRACK_ARTICULATIONS = 256;

/**
 * Longest identifier alphaTab uses as a lookup key or concatenates into one, in characters:
 * 256. GPIF percussion element and articulation names (alphaTab builds
 * `${element}.${articulation}` for every articulation and `${element}.${id}` for every
 * percussion lookup), MusicXML `id` attributes (parts, instruments) and `number` attributes
 * (links and spans, compared per open link). Real names and ids are under 40 characters.
 */
export const MAX_IDENTIFIER_CHARS = 256;

/**
 * Most `<Whammy>` children one GPIF beat may hold: 8. alphaTab adds four whammy points per
 * `<Whammy>` and copies a beat's points once for every reference to the beat, so the points
 * of one definition multiply by its references. A Guitar Pro 6 beat holds one.
 */
export const MAX_GPIF_WHAMMY_PER_BEAT = 8;

/**
 * Most children of one name an XML element may hold when it is not one of the list
 * containers named in the pre-scans: 1,024. A file-sized list under one element is what
 * alphaTab scans or copies per note or per reference; the real list containers (bars, beats,
 * notes, rhythms, automations, measures and so on) have their own caps tied to the structural
 * caps, and every other list in a real file is bounded by a small musical fact (strings,
 * articulations of a drum kit, properties of a note, instruments of a part).
 */
export const MAX_SAME_CHILDREN = 1_024;

/**
 * Most notes (and rests) one MusicXML measure of one part may hold: 8,192, the per-beat note
 * cap ({@link MAX_NOTES_PER_BEAT}) times 128 beats (a 4/4 bar of 128th notes). alphaTab has
 * per-bar passes linear in a bar's beats for each link or span it resolves, so a file-sized
 * measure multiplies them; a dense real measure holds a few hundred.
 */
export const MAX_MUSICXML_MEASURE_NOTES = 8_192;

/**
 * Most bend and whammy points alphaTab may add while it parses, across the file: 2,000,000
 * (10 per note at the note cap). alphaTab copies a Guitar Pro 6 to 8 beat or note definition,
 * points included, once for every reference to it, so this is counted as alphaTab adds them,
 * copies included.
 */
export const MAX_BEND_POINTS = 2_000_000;

/**
 * Most bend points on one note, or whammy points on one beat: 256, above alphaTab's own
 * Guitar Pro 3 to 5 limit of 240. Real bends have at most a dozen.
 */
export const MAX_BEND_POINTS_PER_OBJECT = 256;

/** Most distinct `<voice>` values in one MusicXML part (alphaTab's voice packing is quadratic in them). */
export const MAX_MUSICXML_VOICES_PER_PART = 64;

/**
 * Most lyric lines: distinct `<lyric number>` values in one MusicXML part, `<Line>` elements in
 * one GPIF `<Lyrics>`. alphaTab gives every beat with a lyric an array as long as the line
 * count, so lines times beats is the allocation.
 */
export const MAX_LYRIC_LINES = 16;

/** Most span starts (wedge, octave shift, pedal, bracket, dashes, measure style, wavy line) in a MusicXML file. */
export const MAX_MUSICXML_SPAN_STARTS = 2_000;

/**
 * Most span-notes in a MusicXML file: for each note, the spans started before it in its part,
 * never counting a stop (alphaTab walks every beat a span covers, and an unclosed span runs to
 * the end of its part; matching stops as alphaTab does would need its placement rules, so
 * every span is counted as running to the end of its part).
 */
export const MAX_MUSICXML_SPAN_NOTES = 20_000_000;

/** Most grace notes in a MusicXML file (alphaTab's beat insertion walks back over consecutive graces). */
export const MAX_MUSICXML_GRACE_NOTES = 4_096;

/** Most consecutive grace notes in one MusicXML part and voice. */
export const MAX_MUSICXML_GRACE_RUN = 64;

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
// XML (MusicXML and GPIF)
// ---------------------------------------------------------------------------

/** The attributes of a start tag as written: name and raw value (between the quotes, references not decoded). */
type XmlAttrs = readonly (readonly [string, string])[];

const NO_ATTRS: XmlAttrs = [];

/** What a scanner wants from {@link walkXml}. */
interface XmlVisitor {
  /** Elements whose attributes `start` receives (others get none, which keeps the walk cheap). */
  readonly attributesOf: ReadonlySet<string>;
  /** Elements whose text `value` receives when they close. */
  readonly valuesOf: ReadonlySet<string>;
  /** A start tag; `depth` 0 is the root, `parent` the enclosing element. */
  start(name: string, attrs: XmlAttrs, depth: number, parent: string | undefined): void;
  /** The end of an element started at `depth` (called right after `start` for a self-closing tag). */
  end(name: string, depth: number): void;
  /**
   * The text of a value element: its character-data runs and CDATA sections joined exactly as
   * alphaTab's XML reader keeps them (see {@link xmlRunText}), which is alphaTab's `innerText`
   * of the element when `markup` is false. `markup` is true when the element held a child
   * element, whose text alphaTab's `innerText` would append (the text here leaves it out);
   * `reference` is true when a run held an `&` (decoded here as alphaTab decodes it).
   */
  value(name: string, parent: string | undefined, text: string, markup: boolean, reference: boolean): void;
}

/** A value element whose text is being collected. */
interface OpenValue {
  name: string;
  parent: string | undefined;
  text: string;
  markup: boolean;
  reference: boolean;
}

function localName(name: string): string {
  return name.slice(name.lastIndexOf(":") + 1);
}

/** The four characters alphaTab's XML reader treats as whitespace (not U+00A0 or other Unicode spaces). */
function isXmlWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
}

/**
 * A run of character data (`xml` from `from` to `to`, no markup inside) as alphaTab 1.9.0's
 * XML reader keeps it (`XmlParser._readCharacterData`): trimmed of the four XML whitespace
 * characters only, so U+00A0 and the other Unicode spaces stay, then, when it holds an `&`,
 * with references decoded (`decodeXmlReferences`). alphaTab's `innerText` of an element
 * without child elements is these runs and its CDATA sections (kept as written) joined.
 */
function xmlRunText(xml: string, from: number, to: number): { text: string; reference: boolean } {
  let first = from;
  while (first < to && isXmlWhitespace(xml.charCodeAt(first))) first++;
  let last = to;
  while (last > first && isXmlWhitespace(xml.charCodeAt(last - 1))) last--;
  const raw = xml.slice(first, last);
  return raw.includes("&") ? { text: decodeXmlReferences(raw), reference: true } : { text: raw, reference: false };
}

/** Characters after an `&` within which alphaTab's XML reader looks for the `;` ending a reference (`XmlParser._maxEntityLength`). */
const MAX_REFERENCE_LENGTH = 10;

/**
 * References decoded as alphaTab 1.9.0's XML reader decodes them (`XmlParser._decode`): an `&`
 * followed within 10 characters by a `;`, whose name between them is one of the five
 * predefined entities or a decimal (`#`) or lower-case-x hexadecimal (`#x`) character
 * reference that `Number.parseInt` reads as a code point from 0 to 0x10FFFF, is replaced; any
 * other `&` is kept as written. Linear in the length.
 */
function decodeXmlReferences(text: string): string {
  let result = "";
  let segmentStart = 0;
  let p = 0;
  while (p < text.length) {
    if (text.charCodeAt(p) !== 0x26) {
      p++;
      continue;
    }
    const nameStart = p + 1;
    const maxEnd = Math.min(text.length, nameStart + MAX_REFERENCE_LENGTH);
    let semicolon = nameStart;
    while (semicolon < maxEnd && text.charCodeAt(semicolon) !== 0x3b) semicolon++;
    const resolved = semicolon < maxEnd ? resolveXmlReference(text.slice(nameStart, semicolon)) : null;
    if (resolved === null) {
      p++;
      continue;
    }
    result += text.slice(segmentStart, p) + resolved;
    p = semicolon + 1;
    segmentStart = p;
  }
  return result + text.slice(segmentStart);
}

/** A reference name resolved as alphaTab resolves it (`XmlParser._resolveReference`), or `null` when it does not resolve. */
function resolveXmlReference(name: string): string | null {
  switch (name) {
    case "lt":
      return "<";
    case "gt":
      return ">";
    case "amp":
      return "&";
    case "quot":
      return '"';
    case "apos":
      return "'";
  }
  if (name.length < 2 || name.charCodeAt(0) !== 0x23) return null;
  const hex = name.charCodeAt(1) === 0x78;
  const codePoint = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
  if (Number.isNaN(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return null;
  return String.fromCodePoint(codePoint);
}

function isXmlNameEnd(c: number): boolean {
  return isXmlWhitespace(c) || c === 0x3e || c === 0x2f || c === 0x3d || c === 0x3c;
}

/**
 * Walks XML text without building a tree, with a tokenizer that follows alphaTab's XML reader
 * (comments end at the first `-->`, processing instructions at `?>`, CDATA at `]]>`, the
 * doctype at the first `>` outside `[...]`, attribute values are quoted and may hold `<`), so
 * comments, CDATA, processing instructions and the doctype are stripped and cannot hide or
 * fake elements. Element names match with or without a namespace prefix (alphaTab ignores
 * prefixed ones, so that can only over-count); attribute names match exactly, as alphaTab's.
 * Stops at the first construct alphaTab's reader rejects. Linear in the length.
 */
function walkXml(xml: string, visitor: XmlVisitor): void {
  const n = xml.length;
  const stack: string[] = [];
  const values: (OpenValue | null)[] = [];
  /** Stack indexes of the open value elements, innermost last. */
  const valueDepths: number[] = [];
  let openValue = -1;

  let pos = n > 0 && xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  scan: while (pos < n) {
    if (xml.charCodeAt(pos) !== 0x3c) {
      // A run of character data, kept as alphaTab keeps it.
      let end = xml.indexOf("<", pos);
      if (end < 0) end = n;
      const v = openValue >= 0 ? values[openValue] : null;
      if (v && openValue === stack.length - 1) {
        const run = xmlRunText(xml, pos, end);
        if (run.reference) v.reference = true;
        v.text += run.text;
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
      const name = stack.pop() as string;
      const v = values.pop();
      if (v) {
        visitor.value(v.name, v.parent, v.text, v.markup, v.reference);
        valueDepths.pop();
        openValue = valueDepths.length > 0 ? (valueDepths[valueDepths.length - 1] as number) : -1;
      }
      visitor.end(name, stack.length);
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
    const wantAttrs = visitor.attributesOf.has(name);
    const attrs: [string, string][] = [];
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
      const attrStart = p;
      while (p < n && !isXmlNameEnd(xml.charCodeAt(p))) p++;
      const attrEnd = p;
      while (p < n && isXmlWhitespace(xml.charCodeAt(p))) p++;
      if (xml.charCodeAt(p) !== 0x3d) break scan;
      p++;
      while (p < n && isXmlWhitespace(xml.charCodeAt(p))) p++;
      const quote = xml.charCodeAt(p);
      if (quote !== 0x22 && quote !== 0x27) break scan;
      const close = xml.indexOf(quote === 0x22 ? '"' : "'", p + 1);
      if (close < 0) break scan;
      if (wantAttrs) attrs.push([xml.slice(attrStart, attrEnd), xml.slice(p + 1, close)]);
      p = close + 1;
    }
    pos = p;

    const depth = stack.length; // 0 for the root
    const parent = depth > 0 ? stack[depth - 1] : undefined;
    if (openValue >= 0) {
      const v = values[openValue];
      if (v) v.markup = true;
    }
    visitor.start(name, wantAttrs ? attrs : NO_ATTRS, depth, parent);
    const isValue = visitor.valuesOf.has(name);
    if (selfClosing) {
      if (isValue) visitor.value(name, parent, "", false, false);
      visitor.end(name, depth);
      continue;
    }
    stack.push(name);
    values.push(isValue ? { name, parent, text: "", markup: false, reference: false } : null);
    if (isValue) {
      openValue = values.length - 1;
      valueDepths.push(openValue);
    }
  }
}

/** The raw value of attribute `name`, the last one when it is repeated (as alphaTab keeps it), or `undefined`. */
function attrValue(attrs: XmlAttrs, name: string): string | undefined {
  let found: string | undefined;
  for (const [key, value] of attrs) if (key === name) found = value;
  return found;
}

/**
 * A number as alphaTab reads it (`Number.parseInt(text, 10)`, so `NaN` when absent or not a
 * number); `null` for text holding a reference, which alphaTab decodes, so the written text is
 * not what it reads.
 */
function xmlInt(text: string | undefined): number | null {
  if (text === undefined) return Number.NaN;
  return text.includes("&") ? null : Number.parseInt(text, 10);
}

const REFERENCE_IN_NUMBER = "holds markup or references where alphaTab reads a number";

/**
 * A counter of the children of each open element by name, for {@link XmlVisitor.start}:
 * returns a failure message once an element holds more children of one name than `caps`
 * allows for that parent and child (keyed `parent/child`), or {@link MAX_SAME_CHILDREN} when
 * the pair is not listed; `null` otherwise. Element names come from the file, so a message
 * names them only for a listed pair. Linear in the elements (one map per open depth, cleared
 * when a new element opens at that depth).
 */
function childCounter(caps: ReadonlyMap<string, number>, document: string): (name: string, depth: number, parent: string | undefined) => string | null {
  const perDepth: Map<string, number>[] = [];
  return (name, depth, parent) => {
    // The element starting here begins a fresh count of its own children.
    perDepth[depth + 1]?.clear();
    if (parent === undefined) return null;
    let counts = perDepth[depth];
    if (counts === undefined) {
      counts = new Map();
      perDepth[depth] = counts;
    }
    const count = (counts.get(name) ?? 0) + 1;
    counts.set(name, count);
    const key = `${parent}/${name}`;
    const listed = caps.get(key);
    const cap = listed ?? MAX_SAME_CHILDREN;
    if (count <= cap) return null;
    return listed === undefined
      ? `a ${document} element holds more than ${MAX_SAME_CHILDREN} children of one name, the list cap`
      : `a ${document} <${parent}> holds more than ${cap} <${name}> children, the list cap`;
  };
}

// ---------------------------------------------------------------------------
// MusicXML
// ---------------------------------------------------------------------------

/**
 * Bounds of MusicXML text read with {@link walkXml}, before alphaTab builds its tree.
 *
 * - Parts and bars: `part` children of the root and their `measure` children (partwise),
 *   and `measure` children of the root and their `part` children (timewise), both read
 *   whatever the root is; tracks are the most parts (or `score-part` declarations), bars
 *   the most measures, checked by {@link checkShape}.
 * - Staves: the largest `<staves>` or `<staff>` value (a part with N staves is N tracks):
 *   above {@link MAX_TRACKS} is `too-complex`, and it multiplies the track-bars.
 * - Voices: alphaTab gives every bar of a stave a slot for each distinct `<voice>` value of
 *   that stave, so the distinct values times the track-bars must stay within
 *   {@link MAX_BEATS}; and its voice packing is quadratic in the distinct values of a part,
 *   which may be at most {@link MAX_MUSICXML_VOICES_PER_PART}. A value is keyed exactly as
 *   alphaTab keys it: its text as alphaTab's XML reader keeps it (each run trimmed of space,
 *   line feed, carriage return and tab only, references decoded, CDATA as written; see
 *   `xmlRunText`), then JavaScript-trimmed, empty read as "1". A value with a child element
 *   inside counts as new each time.
 * - Numbers alphaTab sizes arrays or indexes with: `staff-lines`, `frame-strings` and a
 *   `frame-note`'s `string` at most {@link MAX_STRINGS}; a `staff-tuning`'s `line` from 1 to
 *   the `staff-lines` of the same `staff-details` (or {@link MAX_STRINGS} when it has none).
 *   A value with markup or references inside is `too-complex`.
 * - Lyric lines: at most {@link MAX_LYRIC_LINES} distinct `<lyric number>` values per part.
 *   Part ids are read as alphaTab reads them (references decoded), so per-part counts cannot
 *   be split across spellings of one id.
 * - Spans and lines (alphaTab walks every beat a span or a `wavy-line` covers): at most
 *   {@link MAX_MUSICXML_SPAN_STARTS} starts of `wedge`, `octave-shift`, `pedal`, `bracket`,
 *   `dashes`, `measure-repeat`, `slash` and `wavy-line` (any of them not typed `stop` or
 *   `discontinue`), and at most {@link MAX_MUSICXML_SPAN_NOTES} span-notes, each span
 *   counted from its start to the end of its part.
 * - Lists: no element holds more children of one name than its cap: parts and score parts
 *   {@link MAX_TRACKS}, measures {@link MAX_BARS}, a measure's notes, backups, forwards,
 *   directions and harmonies {@link MAX_MUSICXML_MEASURE_NOTES} each, any other list
 *   {@link MAX_SAME_CHILDREN}.
 * - Identifiers: an `id` or `number` attribute of a part, score part, instrument, note link
 *   (`tied`, `slur`, `slide`, `glissando`), span or lyric longer than
 *   {@link MAX_IDENTIFIER_CHARS} characters.
 * - Grace notes (alphaTab walks back over consecutive graces for each beat it inserts): at
 *   most {@link MAX_MUSICXML_GRACE_NOTES}, and at most {@link MAX_MUSICXML_GRACE_RUN} in a
 *   row in one part and voice.
 *
 * Text longer than {@link MAX_MUSICXML_BYTES} characters is `too-complex` (this check also
 * runs on the MusicXML inside an `.mxl`). Linear in the length.
 */
export function prescanMusicXml(xml: string): CapFailure {
  if (xml.length > MAX_MUSICXML_BYTES) {
    return tooComplex(`the MusicXML text is ${xml.length} characters, more than the ${MAX_MUSICXML_BYTES} cap`);
  }
  const s = scanMusicXml(xml);
  if (s.failure !== null) return tooComplex(s.failure);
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

/** What {@link scanMusicXml} read. */
export interface MusicXmlStats {
  parts: number;
  bars: number;
  staves: number;
  voices: number;
  /**
   * The voice keys of each part, by part `id`: `v` and the key alphaTab uses, or `m` and a
   * counter for a value with markup inside. A set stops growing past
   * {@link MAX_MUSICXML_VOICES_PER_PART} + 1 keys.
   */
  partVoices: ReadonlyMap<string, ReadonlySet<string>>;
  /** The first count or value past its cap, as a message; `null` when none. */
  failure: string | null;
}

const MUSICXML_SPANS: ReadonlySet<string> = new Set(["wedge", "octave-shift", "pedal", "bracket", "dashes", "measure-repeat", "slash", "wavy-line"]);
/** Elements whose `id` or `number` alphaTab keys or compares by (besides the spans): parts, instruments, note links. */
const MUSICXML_KEYED: readonly string[] = ["score-part", "score-instrument", "instrument", "midi-instrument", "tied", "slur", "slide", "glissando"];
const MUSICXML_ATTRIBUTES: ReadonlySet<string> = new Set(["part", "lyric", "staff-tuning", ...MUSICXML_SPANS, ...MUSICXML_KEYED]);

/**
 * The MusicXML list containers and their caps (see {@link childCounter}): parts and measures
 * by the track and bar caps, both layouts (partwise `part/measure`, timewise `measure/part`);
 * a measure's notes, and the backups, forwards, directions and harmonies that accompany them,
 * by {@link MAX_MUSICXML_MEASURE_NOTES}.
 */
const MUSICXML_LISTS: ReadonlyMap<string, number> = new Map([
  ["score-partwise/part", MAX_TRACKS],
  ["part-list/score-part", MAX_TRACKS],
  ["part/measure", MAX_BARS],
  ["score-timewise/measure", MAX_BARS],
  ["measure/part", MAX_TRACKS],
  ...["note", "backup", "forward", "direction", "harmony"].flatMap((child): [string, number][] => [
    [`measure/${child}`, MAX_MUSICXML_MEASURE_NOTES],
    [`part/${child}`, MAX_MUSICXML_MEASURE_NOTES],
  ]),
]);
const MUSICXML_VALUES: ReadonlySet<string> = new Set(["voice", "staves", "staff", "frame-strings", "string", "staff-lines"]);

/** Most distinct voices tracked before the count stops mattering (any more fails the check). */
const VOICE_COUNT_STOP = MAX_BEATS + 1;

/** The counts behind {@link prescanMusicXml}. Exported for the tests; not part of the public API. */
export function scanMusicXml(xml: string): MusicXmlStats {
  const voiceSet = new Set<string>();
  let uniqueVoices = 0;
  let staves = 1;
  let rootParts = 0;
  let measuresInPart = 0;
  let maxMeasuresInPart = 0;
  let rootMeasures = 0;
  let partsInMeasure = 0;
  let maxPartsInMeasure = 0;
  let scoreParts = 0;
  let failure: string | null = null;
  const fail = (message: string): void => {
    failure ??= message;
  };

  /** The `id` of the part being read: voices, lyric lines, spans and grace runs are per part. */
  let part = "";
  const partVoices = new Map<string, Set<string>>();
  const partLyrics = new Map<string, Set<string>>();
  const partSpans = new Map<string, number>();
  let spanStarts = 0;
  let spanNotes = 0;
  let graceNotes = 0;
  const graceRuns = new Map<string, number>();
  let noteDepth = -1;
  let noteGrace = false;
  let noteVoice = "";
  let complexValues = 0;
  /** The `staff-lines` of the `staff-details` being read, when it has one. */
  let staffLines = Number.NaN;

  /** Adds `value` to the per-part set in `map`; false once the set holds more than `cap` (it then stops growing). */
  const addPerPart = (map: Map<string, Set<string>>, value: string, cap: number): boolean => {
    let set = map.get(part);
    if (set === undefined) {
      set = new Set();
      map.set(part, set);
    }
    if (set.size <= cap) set.add(value);
    return set.size <= cap;
  };

  /** A count or index alphaTab reads from the text: at most {@link MAX_STRINGS}. */
  const smallCount = (what: string, text: string, complex: boolean): number => {
    const v = complex ? null : xmlInt(text);
    if (v === null) {
      fail(`a MusicXML ${what} ${REFERENCE_IN_NUMBER}`);
      return Number.NaN;
    }
    if (v > MAX_STRINGS) fail(`a MusicXML ${what} is ${v}, more than the ${MAX_STRINGS}-string cap`);
    return v;
  };

  const children = childCounter(MUSICXML_LISTS, "MusicXML");
  /** A part `id` as alphaTab reads it (references decoded), so aliases of one part are one key. */
  const partId = (attrs: XmlAttrs): string => decodeXmlReferences(attrValue(attrs, "id") ?? "");

  walkXml(xml, {
    attributesOf: MUSICXML_ATTRIBUTES,
    valuesOf: MUSICXML_VALUES,
    start(name, attrs, depth, parent) {
      for (const [key, value] of attrs) {
        if ((key === "id" || key === "number") && value.length > MAX_IDENTIFIER_CHARS) {
          fail(`a MusicXML ${key} attribute is longer than ${MAX_IDENTIFIER_CHARS} characters, the identifier cap`);
        }
      }
      if (name === "part") {
        if (depth === 1) {
          rootParts++;
          measuresInPart = 0;
          part = partId(attrs);
        } else if (depth === 2 && parent === "measure") {
          partsInMeasure++;
          if (partsInMeasure > maxPartsInMeasure) maxPartsInMeasure = partsInMeasure;
          part = partId(attrs);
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
      } else if (name === "note") {
        noteDepth = depth;
        noteGrace = false;
        noteVoice = "";
        spanNotes += partSpans.get(part) ?? 0;
        if (spanNotes > MAX_MUSICXML_SPAN_NOTES) {
          fail(`the MusicXML spans cover more than ${MAX_MUSICXML_SPAN_NOTES} notes (each counted to the end of its part), the span cap`);
        }
      } else if (name === "grace" && parent === "note") {
        noteGrace = true;
      } else if (name === "lyric") {
        const number = attrValue(attrs, "number") ?? "";
        if (number.includes("&")) fail(`a MusicXML lyric number ${REFERENCE_IN_NUMBER}`);
        else if (!addPerPart(partLyrics, number, MAX_LYRIC_LINES)) {
          fail(`a MusicXML part has more than ${MAX_LYRIC_LINES} lyric lines, the lyric-line cap`);
        }
      } else if (name === "staff-details") {
        staffLines = Number.NaN;
      } else if (name === "staff-tuning") {
        const line = xmlInt(attrValue(attrs, "line"));
        const top = Number.isFinite(staffLines) ? staffLines : MAX_STRINGS;
        if (line === null) fail(`a MusicXML staff-tuning line ${REFERENCE_IN_NUMBER}`);
        else if (Number.isFinite(line) && (line < 1 || line > top)) {
          fail(`a MusicXML staff-tuning line is ${line}, outside 1 to ${top} (the staff lines)`);
        }
      }
      if (MUSICXML_SPANS.has(name)) {
        const type = attrValue(attrs, "type");
        if (type !== "stop" && type !== "discontinue") {
          spanStarts++;
          partSpans.set(part, (partSpans.get(part) ?? 0) + 1);
          if (spanStarts > MAX_MUSICXML_SPAN_STARTS) fail(`the MusicXML starts more than ${MAX_MUSICXML_SPAN_STARTS} spans, the span cap`);
        }
      }
      // After the specific checks, so their messages win where both apply.
      const list = children(name, depth, parent);
      if (list !== null) fail(list);
    },
    end(name, depth) {
      if (name === "note" && depth === noteDepth) {
        noteDepth = -1;
        const key = `${part}\u0000${noteVoice}`;
        if (!noteGrace) {
          graceRuns.set(key, 0);
          return;
        }
        graceNotes++;
        if (graceNotes > MAX_MUSICXML_GRACE_NOTES) fail(`the MusicXML has more than ${MAX_MUSICXML_GRACE_NOTES} grace notes, the grace-note cap`);
        const run = (graceRuns.get(key) ?? 0) + 1;
        graceRuns.set(key, run);
        if (run > MAX_MUSICXML_GRACE_RUN) fail(`the MusicXML has more than ${MAX_MUSICXML_GRACE_RUN} grace notes in a row, the grace-run cap`);
      }
    },
    value(name, parent, text, markup, reference) {
      const complex = markup || reference;
      switch (name) {
        case "voice": {
          // Keyed as alphaTab keys it: the exact text, JavaScript-trimmed, empty as "1"
          // (`MusicXmlImporter._parseNote`). A value with markup inside counts as new each time.
          const id = markup ? `m${complexValues++}` : `v${text.trim() || "1"}`;
          if (markup) uniqueVoices++;
          else if (voiceSet.size < VOICE_COUNT_STOP) voiceSet.add(id);
          if (!addPerPart(partVoices, id, MAX_MUSICXML_VOICES_PER_PART)) {
            fail(`a MusicXML part has more than ${MAX_MUSICXML_VOICES_PER_PART} distinct voices, the voice cap`);
          }
          if (parent === "note") noteVoice = id;
          return;
        }
        case "staves":
        case "staff": {
          if (complex) {
            fail("a MusicXML staves or staff value holds markup or references");
            return;
          }
          const value = Number.parseInt(text, 10);
          if (Number.isFinite(value) && value > staves) staves = value;
          return;
        }
        case "frame-strings":
          if (parent === "frame") smallCount("frame-strings", text, complex);
          return;
        case "string":
          if (parent === "frame-note") smallCount("frame-note string", text, complex);
          return;
        case "staff-lines":
          staffLines = smallCount("staff-lines", text, complex);
          return;
      }
    },
  });

  return {
    parts: Math.max(rootParts, maxPartsInMeasure, scoreParts),
    bars: Math.max(maxMeasuresInPart, rootMeasures),
    staves,
    voices: Math.max(1, voiceSet.size + uniqueVoices),
    partVoices,
    failure,
  };
}

// ---------------------------------------------------------------------------
// GPIF (Guitar Pro 6 to 8)
// ---------------------------------------------------------------------------

const GPIF_ATTRIBUTES: ReadonlySet<string> = new Set(["Diagram", "Fret"]);
const GPIF_VALUES: ReadonlySet<string> = new Set(["Pitches", "Notes", "Name"]);

/**
 * The GPIF list containers and their caps (see {@link childCounter}), each tied to the cap
 * of what alphaTab makes of an item: master bars {@link MAX_BARS}, bars
 * {@link MAX_TRACK_BARS}, voices, beats and rhythms {@link MAX_BEATS} (the guard's voice and
 * beat caps; a rhythm serves at least one beat), notes {@link MAX_NOTES}, tracks
 * {@link MAX_TRACKS}, automations {@link MAX_BEATS} (each sits at a position in a bar),
 * articulations {@link MAX_GPIF_TRACK_ARTICULATIONS}, lyric lines {@link MAX_LYRIC_LINES},
 * a beat's `<Whammy>` elements {@link MAX_GPIF_WHAMMY_PER_BEAT}.
 */
const GPIF_LISTS: ReadonlyMap<string, number> = new Map([
  ["MasterBars/MasterBar", MAX_BARS],
  ["Bars/Bar", MAX_TRACK_BARS],
  ["Voices/Voice", MAX_BEATS],
  ["Beats/Beat", MAX_BEATS],
  ["Rhythms/Rhythm", MAX_BEATS],
  ["Notes/Note", MAX_NOTES],
  ["Tracks/Track", MAX_TRACKS],
  ["Automations/Automation", MAX_BEATS],
  ["Articulations/Articulation", MAX_GPIF_TRACK_ARTICULATIONS],
  ["Lyrics/Line", MAX_LYRIC_LINES],
  ["Beat/Whammy", MAX_GPIF_WHAMMY_PER_BEAT],
]);

const NOT_SPACE = /\S/gu;

/**
 * Items in a GPIF list as alphaTab counts them (`GpifParser._splitSafe`: split at U+0020,
 * each piece JavaScript-trimmed, empty pieces dropped), counting no further than `stop`.
 * Linear in the length.
 */
function gpifListLength(text: string, stop: number): number {
  let count = 0;
  let from = 0;
  while (count < stop) {
    NOT_SPACE.lastIndex = from;
    const found = NOT_SPACE.exec(text);
    if (found === null) break;
    count++;
    const space = text.indexOf(" ", found.index);
    if (space < 0) break;
    from = space + 1;
  }
  return count;
}

/**
 * Bounds of a `score.gpif` document (Guitar Pro 6 to 8), read with {@link walkXml} before
 * alphaTab builds its tree:
 * - longer than {@link MAX_GPIF_CHARS} characters is `too-complex`;
 * - a chord `Diagram`'s `stringCount` (alphaTab pushes that many entries) above
 *   {@link MAX_STRINGS}, or a diagram `Fret`'s `string` (alphaTab indexes the diagram's
 *   strings with it) outside 0 to {@link MAX_STRINGS} - 1;
 * - a `Pitches` list in a `Property` (a track or stave tuning: alphaTab makes a string of each
 *   item, and its percussion string fitting scans them for every note of a beat) of more than
 *   {@link MAX_STRINGS} items;
 * - a beat's `Notes` list (alphaTab adds a note for each item) of more than
 *   {@link MAX_NOTES_PER_BEAT} items;
 * - more than {@link MAX_GPIF_TRACK_ARTICULATIONS} `Articulation` elements in one `Track`,
 *   under `Articulations` or under an element's `Name` (alphaTab reads both);
 * - a percussion element's or articulation's `Name` (alphaTab concatenates them into lookup
 *   keys) longer than {@link MAX_IDENTIFIER_CHARS} characters, or holding child elements;
 * - more than {@link MAX_LYRIC_LINES} `Line` elements in one `Lyrics` element;
 * - an element holding more children of one name than its cap: the list containers in
 *   `GPIF_LISTS` (master bars, bars, voices, beats, rhythms, notes, tracks, automations,
 *   articulations, lyric lines, and at most {@link MAX_GPIF_WHAMMY_PER_BEAT} `<Whammy>`
 *   elements in a beat, whose points alphaTab copies for every reference to the beat), any
 *   other element {@link MAX_SAME_CHILDREN}.
 * Numbers holding references, and those two lists holding child elements, are `too-complex`
 * too. Every other GPIF number alphaTab reads is either kept as a value or bounded by the
 * model checks in the adapter (see `adapter.ts`). Linear in the length.
 */
export function prescanGpif(text: string): CapFailure {
  if (text.length > MAX_GPIF_CHARS) {
    return tooComplex(`the score.gpif text is ${text.length} characters, more than the ${MAX_GPIF_CHARS} cap`);
  }
  let failure: string | null = null;
  let lyricLines = 0;
  /** Depth of the outermost open `Track` (a `Track` nested inside it does not restart the count), or -1. */
  let trackDepth = -1;
  let articulations = 0;
  const children = childCounter(GPIF_LISTS, "score.gpif");
  walkXml(text, {
    attributesOf: GPIF_ATTRIBUTES,
    valuesOf: GPIF_VALUES,
    start(name, attrs, depth, parent) {
      if (failure !== null) return;
      if (name === "Track" && trackDepth < 0) {
        trackDepth = depth;
        articulations = 0;
      } else if (name === "Articulation" && (parent === "Articulations" || parent === "Name") && trackDepth >= 0) {
        if (++articulations > MAX_GPIF_TRACK_ARTICULATIONS) {
          failure = `a score.gpif track lists more than ${MAX_GPIF_TRACK_ARTICULATIONS} percussion articulations, the articulation cap`;
        }
      } else if (name === "Lyrics") {
        lyricLines = 0;
      } else if (name === "Line" && parent === "Lyrics") {
        if (++lyricLines > MAX_LYRIC_LINES) failure = `a score.gpif track has more than ${MAX_LYRIC_LINES} lyric lines, the lyric-line cap`;
      } else if (name === "Diagram") {
        const strings = xmlInt(attrValue(attrs, "stringCount"));
        if (strings === null) failure = `a score.gpif chord diagram ${REFERENCE_IN_NUMBER}`;
        else if (strings > MAX_STRINGS) failure = `a score.gpif chord diagram declares ${strings} strings, more than the ${MAX_STRINGS}-string cap`;
      } else if (name === "Fret" && parent === "Diagram") {
        const string = xmlInt(attrValue(attrs, "string"));
        if (string === null) failure = `a score.gpif chord diagram ${REFERENCE_IN_NUMBER}`;
        else if (string < 0 || string >= MAX_STRINGS) failure = `a score.gpif chord diagram names string ${string}, outside 0 to ${MAX_STRINGS - 1}`;
      }
      // After the specific checks, so their messages win where both apply.
      failure ??= children(name, depth, parent);
    },
    end(_name, depth) {
      if (depth === trackDepth) trackDepth = -1;
    },
    value(name, parent, list, markup) {
      if (failure !== null) return;
      if (name === "Pitches" && parent === "Property") {
        if (markup) failure = "a score.gpif tuning holds markup where alphaTab reads a list";
        else if (gpifListLength(list, MAX_STRINGS + 1) > MAX_STRINGS) {
          failure = `a score.gpif tuning lists more than ${MAX_STRINGS} strings, the ${MAX_STRINGS}-string cap`;
        }
      } else if (name === "Notes" && parent === "Beat") {
        if (markup) failure = "a score.gpif beat holds markup where alphaTab reads its note list";
        else if (gpifListLength(list, MAX_NOTES_PER_BEAT + 1) > MAX_NOTES_PER_BEAT) {
          failure = `a score.gpif beat lists more than ${MAX_NOTES_PER_BEAT} notes, the per-beat note cap`;
        }
      } else if (name === "Name" && (parent === "Element" || parent === "Articulation")) {
        if (markup) failure = "a score.gpif percussion name holds child elements";
        else if (list.length > MAX_IDENTIFIER_CHARS) {
          failure = `a score.gpif percussion name is longer than ${MAX_IDENTIFIER_CHARS} characters, the identifier cap`;
        }
      }
    },
  });
  return failure === null ? null : tooComplex(failure);
}

// ---------------------------------------------------------------------------
// Guitar Pro 3 to 5
// ---------------------------------------------------------------------------

/**
 * What a Guitar Pro 3 to 5 header declares, that it could not be read to the counts, or that
 * a count before them is past alphaTab's own loop limit (`too-complex`, as alphaTab's own
 * overflow error would be).
 */
export type Gp3To5Header =
  | { kind: "ok"; tracks: number; bars: number; version: number }
  | { kind: "truncated" }
  | { kind: "too-complex"; message: string };

/** alphaTab's own limit on Guitar Pro 3 to 5 notice lines (it throws its overflow error above it). */
const MAX_GP_NOTICE_LINES = 1_000;

/**
 * Reads a Guitar Pro 3 to 5 header up to its bar and track counts, field by field in the
 * order alphaTab's reader uses: the version string (a length byte and a 30-byte field), the
 * information strings (8, or 9 from version 5), the notice lines, the triplet feel (before
 * version 5), the lyrics (from version 4), 19 skipped bytes (from 5.10), the page setup and
 * tempo name (from version 5), the tempo, a flag (from 5.10), the key, the octave (from
 * version 4), the 64-channel MIDI table, the 19 direction markers and 4 skipped bytes (from
 * version 5), then the bar count and track count. Reading never goes past the end: a header
 * that ends early, or a string length alphaTab would refuse, is `truncated`; more than 1,000
 * notice lines is `too-complex`.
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
  if (ok && noticeLines > MAX_GP_NOTICE_LINES) {
    return { kind: "too-complex", message: `the Guitar Pro header declares ${noticeLines} notice lines, more than alphaTab's ${MAX_GP_NOTICE_LINES}-line limit` };
  }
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
