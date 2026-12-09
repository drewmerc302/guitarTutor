import type {
  ChordSymbol,
  IsoDate,
  Key,
  Lens,
  LensBase,
  LensPosition,
  NoteName,
} from "@gt/contracts";
import {
  ACCIDENTALS,
  COLOR_BYS,
  DEGREES_RELATIVE,
  KEY_MODES,
  LABELS,
  LETTERS,
  MAX_FRET,
  MAX_HIDDEN_DEGREES,
  MAX_ID_CHARS,
  POSITION_SYSTEMS,
  QUALITIES,
  SCALES,
  member,
} from "./tables";

/**
 * Validators over untrusted values. Every parser builds a fresh object from
 * validated fields only: nothing parsed is spread or assigned wholesale, and
 * unknown keys are dropped.
 */

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Reads an own property; never walks the prototype chain. */
export function get(o: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
}

/**
 * Own keys of a string-keyed map, or `undefined` when the map has too many
 * keys, an empty or over-long key, or a prototype-pollution key.
 */
export function mapKeys(
  o: Record<string, unknown>,
  maxKeys: number,
  maxKeyChars: number,
): string[] | undefined {
  const keys = Object.keys(o);
  if (keys.length > maxKeys) return undefined;
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k) || k.length === 0 || k.length > maxKeyChars) return undefined;
  }
  return keys;
}

export function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

export function isNum(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

/** Printable ASCII text up to `max` characters. */
export function isSafeText(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length <= max && /^[\x20-\x7e]*$/.test(v);
}

export function isIsoDate(v: unknown): v is IsoDate {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1) return false;
  const d = new Date(Date.UTC(2000, month - 1, day));
  d.setUTCFullYear(year);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * An empty string-keyed map with no prototype. Parsed profile maps (items,
 * focus minutes, days) use this so attacker-chosen keys such as `toString` or
 * `hasOwnProperty` are plain data and never shadow `Object.prototype` members.
 * Consumers must not call prototype methods on these maps; use `Object.keys`,
 * `Object.hasOwn` or `in`.
 */
export function nullMap<V>(): { [key: string]: V } {
  return Object.create(null) as { [key: string]: V };
}

export function parseNote(v: unknown): NoteName | undefined {
  if (!isRecord(v)) return undefined;
  const letter = member(LETTERS, get(v, "letter"));
  const accidental = member(ACCIDENTALS, get(v, "accidental"));
  if (letter === undefined || accidental === undefined) return undefined;
  return { letter, accidental };
}

export function parseKey(v: unknown): Key | undefined {
  if (!isRecord(v)) return undefined;
  const tonic = parseNote(get(v, "tonic"));
  const mode = member(KEY_MODES, get(v, "mode"));
  if (tonic === undefined || mode === undefined) return undefined;
  return { tonic, mode };
}

function parseChord(v: unknown): ChordSymbol | undefined {
  if (!isRecord(v)) return undefined;
  const root = parseNote(get(v, "root"));
  const quality = member(QUALITIES, get(v, "quality"));
  if (root === undefined || quality === undefined) return undefined;
  const chord: ChordSymbol = { root, quality };
  const rawBass = get(v, "bass");
  if (rawBass !== undefined) {
    const bass = parseNote(rawBass);
    if (bass === undefined) return undefined;
    chord.bass = bass;
  }
  return chord;
}

function parsePosition(v: unknown): LensPosition | undefined {
  if (!isRecord(v)) return undefined;
  const system = member(POSITION_SYSTEMS, get(v, "system"));
  if (system === undefined) return undefined;
  const pos: LensPosition = { system };
  const id = get(v, "id");
  if (id !== undefined) {
    if (!isSafeText(id, MAX_ID_CHARS)) return undefined;
    pos.id = id;
  }
  const lo = get(v, "loFret");
  const hi = get(v, "hiFret");
  if (lo !== undefined) {
    if (!isInt(lo, 0, MAX_FRET)) return undefined;
    pos.loFret = lo;
  }
  if (hi !== undefined) {
    if (!isInt(hi, 0, MAX_FRET)) return undefined;
    pos.hiFret = hi;
  }
  if (pos.loFret !== undefined && pos.hiFret !== undefined && pos.loFret > pos.hiFret) {
    return undefined;
  }
  return pos;
}

function parseHidden(v: unknown): number[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_HIDDEN_DEGREES) return undefined;
  const out: number[] = [];
  for (const d of v as unknown[]) {
    if (!isInt(d, 0, 11)) return undefined;
    out.push(d);
  }
  return out;
}

export function parseLensBase(v: unknown): LensBase | undefined {
  if (!isRecord(v)) return undefined;
  const key = parseKey(get(v, "key"));
  const degreesRelativeTo = member(DEGREES_RELATIVE, get(v, "degreesRelativeTo"));
  const labels = member(LABELS, get(v, "labels"));
  const colorBy = member(COLOR_BYS, get(v, "colorBy"));
  const ghosts = get(v, "ghosts");
  if (
    key === undefined ||
    degreesRelativeTo === undefined ||
    labels === undefined ||
    colorBy === undefined ||
    typeof ghosts !== "boolean"
  ) {
    return undefined;
  }
  const lens: LensBase = { key, degreesRelativeTo, labels, colorBy, ghosts };
  const rawScale = get(v, "scale");
  if (rawScale !== undefined) {
    const scale = member(SCALES, rawScale);
    if (scale === undefined) return undefined;
    lens.scale = scale;
  }
  const rawChord = get(v, "chord");
  if (rawChord !== undefined) {
    const chord = parseChord(rawChord);
    if (chord === undefined) return undefined;
    lens.chord = chord;
  }
  const rawPosition = get(v, "position");
  if (rawPosition !== undefined) {
    const position = parsePosition(rawPosition);
    if (position === undefined) return undefined;
    lens.position = position;
  }
  const rawHidden = get(v, "hiddenDegrees");
  if (rawHidden !== undefined) {
    const hidden = parseHidden(rawHidden);
    if (hidden === undefined) return undefined;
    lens.hiddenDegrees = hidden;
  }
  return lens;
}

export function parseLens(v: unknown): Lens | undefined {
  const lens: Lens | undefined = parseLensBase(v);
  if (lens === undefined || !isRecord(v)) return undefined;
  const rawOverlay = get(v, "overlay");
  if (rawOverlay !== undefined) {
    const overlay = parseLensBase(rawOverlay);
    if (overlay === undefined) return undefined;
    lens.overlay = overlay;
  }
  return lens;
}
