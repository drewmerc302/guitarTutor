import type {
  AppState,
  ChordSymbol,
  DecodeResult,
  DecodeWarning,
  EncodeStateFailure,
  ExerciseSettings,
  Key,
  Lens,
  LensBase,
  LensPosition,
  NoteName,
  Result,
} from "@gt/contracts";
import {
  ACCENTS,
  ACCIDENTALS,
  COLOR_BYS,
  DEGREES_RELATIVE,
  DIRECTIONS,
  KEY_MODES,
  LABELS,
  LETTERS,
  MAX_FRET,
  MAX_HIDDEN_DEGREES,
  MAX_ID_CHARS,
  MAX_INDEX_CHARS,
  MAX_STRINGS,
  MAX_STRUM_CHARS,
  MIN_STRINGS,
  PATTERNS,
  PICKINGS,
  POSITION_SYSTEMS,
  QUALITIES,
  RHYTHMS,
  SCALES,
} from "./tables";
import { isSafeText } from "./validate";

/**
 * URL state codec, version 1 (02 section 9).
 *
 * Text is `v1.` followed by dot-separated fields in fixed order:
 *
 *   1 screen    `e` explore, `p` practice
 *   2 key       letter, accidental char, mode index (base 36)
 *   3 tuning    two lowercase hex digits per string, string 1 first
 *   4 capo      decimal
 *   5 lens      base lens, then `*` and an overlay lens when present
 *   6 exercise  six digits: pattern, rhythm, direction, accent, picking, legato
 *   7 strum     `s` then escaped text; empty when absent
 *   8 bpm       decimal
 *
 * Trailing empty fields are dropped. A lens is `_`-separated: key, scale
 * index, chord, position, flags (relative-to, labels, colour, ghosts as four
 * digits), hidden degrees (`-` for an empty list). Free text (position ids,
 * strum pattern) escapes every character outside `A-Za-z0-9-` as `~xx` or
 * `!xxxx`, so no delimiter ever appears inside a field.
 *
 * Decoding is total: it never throws and never echoes input into warnings.
 */

/** Longest encoded state; longer text is refused (and offered as file export). */
export const MAX_URL_CHARS = 2000;

const ACC_CHARS = "wbnsx";
const HIDDEN_CHARS = "0123456789ab";
const NOTE_RE = /^[A-G][wbnsx]$/;

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/** Index of `v` in `list` as base 36, or `-` (which never decodes) when absent. */
function idx<T>(list: readonly T[], v: T): string {
  const i = list.indexOf(v);
  return i < 0 ? "-" : i.toString(36);
}

function hex(n: number, width: number): string {
  return Number.isInteger(n) && n >= 0 && n < 16 ** width ? n.toString(16).padStart(width, "0") : "?";
}

function escapeText(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (/[A-Za-z0-9-]/.test(ch)) out += ch;
    else {
      const code = s.charCodeAt(i);
      out += code < 256 ? `~${hex(code, 2)}` : `!${hex(code, 4)}`;
    }
  }
  return out;
}

function encNote(n: NoteName): string {
  return n.letter + (ACC_CHARS[ACCIDENTALS.indexOf(n.accidental)] ?? "?");
}

function encKey(k: Key): string {
  return encNote(k.tonic) + idx(KEY_MODES, k.mode);
}

function encChord(c: ChordSymbol): string {
  return encNote(c.root) + idx(QUALITIES, c.quality) + (c.bass ? `-${encNote(c.bass)}` : "");
}

function encPosition(p: LensPosition): string {
  const sys = p.system;
  if (sys === "window") return `w${p.loFret ?? ""}-${p.hiFret ?? ""}`;
  const tag = sys === "caged" ? "c" : sys === "3nps" ? "n" : "b";
  return tag + (p.id === undefined ? "" : escapeText(p.id));
}

function encBase(b: LensBase): string {
  const hidden =
    b.hiddenDegrees === undefined
      ? ""
      : b.hiddenDegrees.length === 0
        ? "-"
        : b.hiddenDegrees.map((d) => HIDDEN_CHARS[d] ?? "?").join("");
  const flags =
    idx(DEGREES_RELATIVE, b.degreesRelativeTo) +
    idx(LABELS, b.labels) +
    idx(COLOR_BYS, b.colorBy) +
    (b.ghosts ? "1" : "0");
  const parts = [
    encKey(b.key),
    b.scale === undefined ? "" : idx(SCALES, b.scale),
    b.chord === undefined ? "" : encChord(b.chord),
    b.position === undefined ? "" : encPosition(b.position),
    flags,
    hidden,
  ];
  while (parts.length > 5 && parts[parts.length - 1] === "") parts.pop();
  return parts.join("_");
}

function encLens(l: Lens): string {
  return encBase(l) + (l.overlay === undefined ? "" : `*${encBase(l.overlay)}`);
}

function encExercise(e: ExerciseSettings): string {
  return (
    idx(PATTERNS, e.pattern) +
    idx(RHYTHMS, e.rhythm) +
    idx(DIRECTIONS, e.direction) +
    idx(ACCENTS, e.accent) +
    idx(PICKINGS, e.picking) +
    (e.legato ? "1" : "0")
  );
}

/**
 * Encodes shareable state as `v1.` text. Refuses with `too-long` past
 * {@link MAX_URL_CHARS}; the caller then offers file export instead.
 */
export function encodeState(state: AppState): Result<string, EncodeStateFailure> {
  const fields = [
    "v1",
    state.screen === "explore" ? "e" : "p",
    encKey(state.key),
    state.tuning.map((n) => hex(n, 2)).join(""),
    String(state.capo),
    encLens(state.lens),
    state.exercise === undefined ? "" : encExercise(state.exercise),
    state.strumPattern === undefined ? "" : `s${escapeText(state.strumPattern)}`,
    state.bpm === undefined ? "" : String(state.bpm),
  ];
  while (fields.length > 6 && fields[fields.length - 1] === "") fields.pop();
  const text = fields.join(".");
  if (text.length > MAX_URL_CHARS) {
    return { ok: false, reason: "too-long", message: "State is too long for a link." };
  }
  return { ok: true, value: text };
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

function fromIdx<T>(list: readonly T[], s: string): T | undefined {
  if (!new RegExp(`^[0-9a-z]{1,${MAX_INDEX_CHARS}}$`).test(s)) return undefined;
  return list[parseInt(s, 36)];
}

function unescapeText(s: string, max: number): string | undefined {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const ch = s.charAt(i);
    if (/[A-Za-z0-9-]/.test(ch)) {
      out += ch;
      i += 1;
    } else if (ch === "~" || ch === "!") {
      const width = ch === "~" ? 2 : 4;
      const digits = s.slice(i + 1, i + 1 + width);
      if (!new RegExp(`^[0-9a-f]{${width}}$`).test(digits)) return undefined;
      out += String.fromCharCode(parseInt(digits, 16));
      i += 1 + width;
    } else {
      return undefined;
    }
    if (out.length > max) return undefined;
  }
  return out;
}

function decNote(s: string): NoteName | undefined {
  if (!NOTE_RE.test(s)) return undefined;
  const letter = LETTERS.find((l) => l === s.charAt(0));
  const accidental = ACCIDENTALS[ACC_CHARS.indexOf(s.charAt(1))];
  if (letter === undefined || accidental === undefined) return undefined;
  return { letter, accidental };
}

function decKey(s: string): Key | undefined {
  if (s.length < 3 || s.length > 2 + MAX_INDEX_CHARS) return undefined;
  const tonic = decNote(s.slice(0, 2));
  const mode = fromIdx(KEY_MODES, s.slice(2));
  if (tonic === undefined || mode === undefined) return undefined;
  return { tonic, mode };
}

function decChord(s: string): ChordSymbol | undefined {
  const m = new RegExp(`^([A-G][wbnsx])([0-9a-z]{1,${MAX_INDEX_CHARS}})(?:-([A-G][wbnsx]))?$`).exec(s);
  if (m === null) return undefined;
  const root = decNote(m[1] ?? "");
  const quality = fromIdx(QUALITIES, m[2] ?? "");
  if (root === undefined || quality === undefined) return undefined;
  const chord: ChordSymbol = { root, quality };
  if (m[3] !== undefined) {
    const bass = decNote(m[3]);
    if (bass === undefined) return undefined;
    chord.bass = bass;
  }
  return chord;
}

function decFret(s: string): number | undefined {
  if (!/^\d{1,2}$/.test(s)) return undefined;
  const n = Number(s);
  return n <= MAX_FRET ? n : undefined;
}

function decPosition(s: string): LensPosition | undefined {
  const tag = s.charAt(0);
  const rest = s.slice(1);
  if (tag === "w") {
    const m = /^(\d{0,2})-(\d{0,2})$/.exec(rest);
    if (m === null) return undefined;
    const pos: LensPosition = { system: "window" };
    if (m[1] !== "") {
      const lo = decFret(m[1] ?? "");
      if (lo === undefined) return undefined;
      pos.loFret = lo;
    }
    if (m[2] !== "") {
      const hi = decFret(m[2] ?? "");
      if (hi === undefined) return undefined;
      pos.hiFret = hi;
    }
    if (pos.loFret !== undefined && pos.hiFret !== undefined && pos.loFret > pos.hiFret) {
      return undefined;
    }
    return pos;
  }
  const system = tag === "c" ? "caged" : tag === "n" ? "3nps" : tag === "b" ? "box" : undefined;
  if (system === undefined || !POSITION_SYSTEMS.includes(system)) return undefined;
  const pos: LensPosition = { system };
  if (rest !== "") {
    const id = unescapeText(rest, MAX_ID_CHARS);
    if (id === undefined || !isSafeText(id, MAX_ID_CHARS)) return undefined;
    pos.id = id;
  }
  return pos;
}

function decBase(s: string): LensBase | undefined {
  const parts = s.split("_");
  if (parts.length < 5 || parts.length > 6) return undefined;
  const key = decKey(parts[0] ?? "");
  const flags = /^(\d)(\d)(\d)([01])$/.exec(parts[4] ?? "");
  if (key === undefined || flags === null) return undefined;
  const degreesRelativeTo = DEGREES_RELATIVE[Number(flags[1])];
  const labels = LABELS[Number(flags[2])];
  const colorBy = COLOR_BYS[Number(flags[3])];
  if (degreesRelativeTo === undefined || labels === undefined || colorBy === undefined) {
    return undefined;
  }
  const lens: LensBase = { key, degreesRelativeTo, labels, colorBy, ghosts: flags[4] === "1" };
  const scaleText = parts[1] ?? "";
  if (scaleText !== "") {
    const scale = fromIdx(SCALES, scaleText);
    if (scale === undefined) return undefined;
    lens.scale = scale;
  }
  const chordText = parts[2] ?? "";
  if (chordText !== "") {
    const chord = decChord(chordText);
    if (chord === undefined) return undefined;
    lens.chord = chord;
  }
  const positionText = parts[3] ?? "";
  if (positionText !== "") {
    const position = decPosition(positionText);
    if (position === undefined) return undefined;
    lens.position = position;
  }
  const hiddenText = parts[5] ?? "";
  if (hiddenText === "-") lens.hiddenDegrees = [];
  else if (hiddenText !== "") {
    if (hiddenText.length > MAX_HIDDEN_DEGREES) return undefined;
    const hidden: number[] = [];
    for (const ch of hiddenText) {
      const i = HIDDEN_CHARS.indexOf(ch);
      if (i < 0) return undefined;
      hidden.push(i);
    }
    lens.hiddenDegrees = hidden;
  }
  return lens;
}

function decLens(s: string): Lens | undefined {
  const parts = s.split("*");
  if (parts.length > 2) return undefined;
  const lens: Lens | undefined = decBase(parts[0] ?? "");
  if (lens === undefined) return undefined;
  if (parts.length === 2) {
    const overlay = decBase(parts[1] ?? "");
    if (overlay === undefined) return undefined;
    lens.overlay = overlay;
  }
  return lens;
}

function decExercise(s: string): ExerciseSettings | undefined {
  const m = new RegExp(`^([0-9a-z]{1,${MAX_INDEX_CHARS}})(\\d)(\\d)(\\d)(\\d)([01])$`).exec(s);
  if (m === null) return undefined;
  const pattern = fromIdx(PATTERNS, m[1] ?? "");
  const rhythm = RHYTHMS[Number(m[2])];
  const direction = DIRECTIONS[Number(m[3])];
  const accent = ACCENTS[Number(m[4])];
  const picking = PICKINGS[Number(m[5])];
  if (
    pattern === undefined ||
    rhythm === undefined ||
    direction === undefined ||
    accent === undefined ||
    picking === undefined
  ) {
    return undefined;
  }
  return { pattern, rhythm, direction, accent, picking, legato: m[6] === "1" };
}

function decTuning(s: string): number[] | undefined {
  if (!/^[0-9a-f]+$/.test(s) || s.length % 2 !== 0) return undefined;
  const count = s.length / 2;
  if (count < MIN_STRINGS || count > MAX_STRINGS) return undefined;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const n = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    if (n > 127) return undefined;
    out.push(n);
  }
  return out;
}

function decCapo(s: string): number | undefined {
  return decFret(s);
}

function decStrum(s: string): string | undefined {
  if (!s.startsWith("s")) return undefined;
  const text = unescapeText(s.slice(1), MAX_STRUM_CHARS);
  return text !== undefined && isSafeText(text, MAX_STRUM_CHARS) ? text : undefined;
}

function decBpm(s: string): number | undefined {
  if (!/^\d{1,3}$/.test(s)) return undefined;
  const n = Number(s);
  return n >= 1 ? n : undefined;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Number of fields after the `v1` tag: screen, key, tuning, capo, lens, exercise, strum, bpm. */
const MAX_FIELDS = 8;
const REQUIRED_FIELDS = 5;

/**
 * Decodes `v1.` text. Never throws. Unknown version, malformed or over-long
 * text returns a copy of `defaults` with one typed warning; a field that fails
 * validation falls back to the default for that field with an `invalid-field`
 * warning. Warnings never contain input text.
 */
export function decodeState(text: string, defaults: AppState): DecodeResult {
  const whole = (warning: DecodeWarning): DecodeResult => ({
    state: clone(defaults),
    warnings: [warning],
  });
  if (typeof text !== "string") return whole({ code: "malformed" });
  if (text.length > MAX_URL_CHARS) return whole({ code: "too-long" });
  const tag = /^v(\d{1,6})\./.exec(text);
  if (tag === null) return whole({ code: "malformed" });
  if (tag[1] !== "1") return whole({ code: "unknown-version" });
  const fields = text.slice(3).split(".");
  if (fields.length < REQUIRED_FIELDS || fields.length > MAX_FIELDS) {
    return whole({ code: "malformed" });
  }

  const warnings: DecodeWarning[] = [];
  const bad = (field: string): void => {
    warnings.push({ code: "invalid-field", field });
  };

  const screenText = fields[0];
  const screen = screenText === "e" ? "explore" : screenText === "p" ? "practice" : undefined;
  if (screen === undefined) bad("screen");
  const key = decKey(fields[1] ?? "");
  if (key === undefined) bad("key");
  const tuning = decTuning(fields[2] ?? "");
  if (tuning === undefined) bad("tuning");
  const capo = decCapo(fields[3] ?? "");
  if (capo === undefined) bad("capo");
  const lens = decLens(fields[4] ?? "");
  if (lens === undefined) bad("lens");

  const state: AppState = {
    screen: screen ?? defaults.screen,
    key: key ?? clone(defaults.key),
    tuning: tuning ?? [...defaults.tuning],
    capo: capo ?? defaults.capo,
    lens: lens ?? clone(defaults.lens),
  };

  const exerciseText = fields[5] ?? "";
  if (exerciseText !== "") {
    const exercise = decExercise(exerciseText);
    if (exercise !== undefined) state.exercise = exercise;
    else {
      bad("exercise");
      if (defaults.exercise !== undefined) state.exercise = clone(defaults.exercise);
    }
  }
  const strumText = fields[6] ?? "";
  if (strumText !== "") {
    const strum = decStrum(strumText);
    if (strum !== undefined) state.strumPattern = strum;
    else {
      bad("strumPattern");
      if (defaults.strumPattern !== undefined) state.strumPattern = defaults.strumPattern;
    }
  }
  const bpmText = fields[7] ?? "";
  if (bpmText !== "") {
    const bpm = decBpm(bpmText);
    if (bpm !== undefined) state.bpm = bpm;
    else {
      bad("bpm");
      if (defaults.bpm !== undefined) state.bpm = defaults.bpm;
    }
  }
  return { state, warnings };
}
