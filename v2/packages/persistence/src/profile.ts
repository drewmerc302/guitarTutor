import type {
  AnyProfile,
  ImportProfileFailure,
  IsoDate,
  ItemStats,
  ItemStatsMap,
  LoopRange,
  MigrateFailure,
  PracticeDay,
  PracticeLog,
  Profile,
  ProfileSchemaVersion,
  Result,
  SavedLens,
  Settings,
} from "@gt/contracts";
import {
  CAMERAS,
  DEPICTIONS,
  HANDEDNESS,
  LABELS,
  COLOR_BYS,
  LOOKAHEADS,
  MAX_FRET,
  MAX_STRINGS,
  MIN_STRINGS,
  ORIENTATIONS,
  member,
} from "./tables";
import {
  get,
  isInt,
  isIsoDate,
  isNum,
  isRecord,
  isSafeText,
  mapKeys,
  nullMap,
  parseLens,
} from "./validate";

/** The current profile schema version. */
export const CURRENT_SCHEMA_VERSION: ProfileSchemaVersion = 1;

/**
 * Size cap for an imported profile file, in characters of JSON text: 5,000,000
 * (about 5 MB for ASCII). Over the cap, `importProfile` returns `too-large`
 * before parsing. A year of daily practice and hundreds of items is well under
 * 1 MB, so the cap is a hostile-file guard, not a working limit.
 */
export const MAX_PROFILE_CHARS = 5_000_000;

// Structural caps for the maps and lists inside a profile.
const MAX_DAYS = 20_000;
const MAX_FOCUSES = 5_000;
const MAX_ITEMS = 20_000;
const MAX_LOOPS = 1_000;
const MAX_SAVED_LENSES = 5_000;
const MAX_KEY_CHARS = 200;
const MAX_NAME_CHARS = 200;
const MAX_NOTE_CHARS = 5_000;
const MAX_COUNT = 1_000_000_000;
const MAX_MINUTES = 1_000_000;

/**
 * The limits that what a player types and saves can reach. A profile over one
 * of them is refused as a whole when it is read, so whoever writes a profile
 * has to stay within them.
 * @public
 */
export const PROFILE_LIMITS = {
  savedLenses: MAX_SAVED_LENSES,
  /** Characters (UTF-16 units) in the name of a saved lens. */
  nameChars: MAX_NAME_CHARS,
  /** Characters in the note for the next session. */
  noteChars: MAX_NOTE_CHARS,
  /** Characters in the name of what was practised. */
  focusChars: MAX_KEY_CHARS,
} as const;

function parseTuning(v: unknown): number[] | undefined {
  if (!Array.isArray(v) || v.length < MIN_STRINGS || v.length > MAX_STRINGS) return undefined;
  const out: number[] = [];
  for (const n of v as unknown[]) {
    if (!isInt(n, 0, 127)) return undefined;
    out.push(n);
  }
  return out;
}

function parseSettings(v: unknown): Settings | undefined {
  if (!isRecord(v)) return undefined;
  const lookahead = member(LOOKAHEADS, get(v, "lookahead"));
  const camera = member(CAMERAS, get(v, "camera"));
  const depiction = member(DEPICTIONS, get(v, "depiction"));
  const labels = member(LABELS, get(v, "labels"));
  const colorBy = member(COLOR_BYS, get(v, "colorBy"));
  const orientation = member(ORIENTATIONS, get(v, "orientation"));
  const handedness = member(HANDEDNESS, get(v, "handedness"));
  const latencyMs = get(v, "latencyMs");
  const countIn = member([0, 1, 2] as const, get(v, "countIn"));
  const tuning = parseTuning(get(v, "tuning"));
  const capo = get(v, "capo");
  // Newer than some saved profiles: may be missing, but not wrong.
  const rawKeys = get(v, "shortcutKeys");
  const shortcutKeys = member(["all", "pedal"] as const, rawKeys);
  const rawTheme = get(v, "theme");
  const rawChordLabels = get(v, "chordLabels");
  const chordLabels = member(LABELS, rawChordLabels);
  const theme = member(["system", "light", "dark"] as const, rawTheme);
  if (
    (rawKeys !== undefined && shortcutKeys === undefined) ||
    (rawTheme !== undefined && theme === undefined) ||
    (rawChordLabels !== undefined && chordLabels === undefined) ||
    lookahead === undefined ||
    camera === undefined ||
    depiction === undefined ||
    labels === undefined ||
    colorBy === undefined ||
    orientation === undefined ||
    handedness === undefined ||
    !isNum(latencyMs, -300, 300) ||
    countIn === undefined ||
    tuning === undefined ||
    !isInt(capo, 0, MAX_FRET)
  ) {
    return undefined;
  }
  return {
    lookahead,
    camera,
    depiction,
    labels,
    colorBy,
    orientation,
    handedness,
    latencyMs,
    countIn,
    tuning,
    capo,
    ...(shortcutKeys === undefined ? {} : { shortcutKeys }),
    ...(theme === undefined ? {} : { theme }),
    ...(chordLabels === undefined ? {} : { chordLabels }),
  };
}

/** A map of focus name to minutes. */
function parseMinutesMap(v: unknown, maxKeys: number): { [focus: string]: number } | undefined {
  if (!isRecord(v)) return undefined;
  const keys = mapKeys(v, maxKeys, MAX_KEY_CHARS);
  if (keys === undefined) return undefined;
  const out = nullMap<number>();
  for (const k of keys) {
    const minutes = get(v, k);
    if (!isNum(minutes, 0, MAX_MINUTES)) return undefined;
    out[k] = minutes;
  }
  return out;
}

function parsePracticeDay(v: unknown): PracticeDay | undefined {
  if (!isRecord(v)) return undefined;
  const minutes = get(v, "minutes");
  const byFocus = parseMinutesMap(get(v, "byFocus"), MAX_FOCUSES);
  if (!isNum(minutes, 0, MAX_MINUTES) || byFocus === undefined) return undefined;
  return { minutes, byFocus };
}

function parsePractice(v: unknown): PracticeLog | undefined {
  if (!isRecord(v)) return undefined;
  const rawDays = get(v, "days");
  if (!isRecord(rawDays)) return undefined;
  const dayKeys = mapKeys(rawDays, MAX_DAYS, 10);
  if (dayKeys === undefined) return undefined;
  const days = nullMap<PracticeDay>() as { [date: IsoDate]: PracticeDay };
  for (const k of dayKeys) {
    if (!isIsoDate(k)) return undefined;
    const day = parsePracticeDay(get(rawDays, k));
    if (day === undefined) return undefined;
    days[k] = day;
  }
  const focusMinutes = parseMinutesMap(get(v, "focusMinutes"), MAX_FOCUSES);
  const bestStreak = get(v, "bestStreak");
  if (focusMinutes === undefined || !isInt(bestStreak, 0, MAX_COUNT)) return undefined;
  const log: PracticeLog = { days, focusMinutes, bestStreak };
  const rawNote = get(v, "nextNote");
  if (rawNote !== undefined) {
    const nextNote = parseTyped(rawNote, MAX_NOTE_CHARS);
    if (nextNote === undefined) return undefined;
    log.nextNote = nextNote;
  }
  return log;
}

/** Control characters other than tab and line feed, and the marks that turn the direction of the text around them. */
// eslint-disable-next-line no-control-regex -- taking them out is the point
const MISLEADING = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** Free text a person typed: any string up to `max` characters, without what could make it read as something else. */
function parseTyped(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.length <= max ? v.replace(MISLEADING, "") : undefined;
}

function parseLoop(v: unknown): LoopRange | undefined {
  if (!isRecord(v)) return undefined;
  const a = get(v, "a");
  const b = get(v, "b");
  if (!isInt(a, 0, MAX_COUNT) || !isInt(b, 0, MAX_COUNT) || a >= b) return undefined;
  return { a, b };
}

function parseItemStats(v: unknown): ItemStats | undefined {
  if (!isRecord(v)) return undefined;
  const bestBpm = get(v, "bestBpm");
  const lastPlayed = get(v, "lastPlayed");
  const laps = get(v, "laps");
  const attempts = get(v, "attempts");
  const correct = get(v, "correct");
  const rawLoops = get(v, "loops");
  if (
    !(bestBpm === null || isNum(bestBpm, 0, 10_000)) ||
    !(lastPlayed === null || isIsoDate(lastPlayed)) ||
    !isInt(laps, 0, MAX_COUNT) ||
    !isInt(attempts, 0, MAX_COUNT) ||
    !isInt(correct, 0, MAX_COUNT) ||
    !Array.isArray(rawLoops) ||
    rawLoops.length > MAX_LOOPS
  ) {
    return undefined;
  }
  const loops: LoopRange[] = [];
  for (const l of rawLoops as unknown[]) {
    const loop = parseLoop(l);
    if (loop === undefined) return undefined;
    loops.push(loop);
  }
  return { bestBpm, lastPlayed, laps, attempts, correct, loops };
}

function parseItems(v: unknown): ItemStatsMap | undefined {
  if (!isRecord(v)) return undefined;
  const keys = mapKeys(v, MAX_ITEMS, MAX_KEY_CHARS);
  if (keys === undefined) return undefined;
  const out: ItemStatsMap = nullMap<ItemStats>();
  for (const k of keys) {
    const stats = parseItemStats(get(v, k));
    if (stats === undefined) return undefined;
    out[k] = stats;
  }
  return out;
}

function parseSavedLenses(v: unknown): SavedLens[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_SAVED_LENSES) return undefined;
  const out: SavedLens[] = [];
  for (const entry of v as unknown[]) {
    if (!isRecord(entry)) return undefined;
    const id = get(entry, "id");
    const name = parseTyped(get(entry, "name"), MAX_NAME_CHARS);
    const lens = parseLens(get(entry, "lens"));
    if (!isSafeText(id, MAX_KEY_CHARS) || name === undefined) return undefined;
    if (lens === undefined) return undefined;
    // Newer than some saved profiles: may be missing, but not wrong.
    const rawTuning = get(entry, "tuning");
    const rawCapo = get(entry, "capo");
    const tuning = rawTuning === undefined ? undefined : parseTuning(rawTuning);
    if (rawTuning !== undefined && tuning === undefined) return undefined;
    if (rawCapo !== undefined && !isInt(rawCapo, 0, MAX_FRET)) return undefined;
    out.push({ id, name, lens, ...(tuning === undefined ? {} : { tuning }), ...(rawCapo === undefined ? {} : { capo: rawCapo }) });
  }
  return out;
}

/** Strict parser for a version 1 document; builds a fresh object. */
function parseProfileV1(doc: Record<string, unknown>): Profile | undefined {
  const settings = parseSettings(get(doc, "settings"));
  const practice = parsePractice(get(doc, "practice"));
  const items = parseItems(get(doc, "items"));
  const savedLenses = parseSavedLenses(get(doc, "savedLenses"));
  if (
    settings === undefined ||
    practice === undefined ||
    items === undefined ||
    savedLenses === undefined
  ) {
    return undefined;
  }
  return { schemaVersion: 1, settings, practice, items, savedLenses };
}

type Parser = (doc: Record<string, unknown>) => AnyProfile | undefined;
type Step = (doc: AnyProfile) => AnyProfile;

/**
 * Strict parsers by schema version. Adding version n+1: add its interface to
 * the contracts, add `parseProfileV<n+1>` here, add `STEPS[n]`, bump
 * `CURRENT_SCHEMA_VERSION` and add `test/fixtures/profile-v<n+1>.json`.
 */
const PARSERS: Readonly<Record<number, Parser>> = { 1: parseProfileV1 };

/**
 * Pure migrations: `STEPS[n]` turns a valid version n document into version
 * n+1. Empty until version 2 exists.
 */
const STEPS: Readonly<Record<number, Step>> = {};

/**
 * Validates a profile document of any known schema version and migrates it,
 * step by step, to the current version. The result is a fresh object; the
 * input is never mutated.
 */
export function migrate(doc: unknown): Result<Profile, MigrateFailure> {
  if (!isRecord(doc)) return { ok: false, reason: "wrong-shape", message: "Not a profile." };
  const version = get(doc, "schemaVersion");
  if (typeof version !== "number") {
    return { ok: false, reason: "wrong-shape", message: "Missing schema version." };
  }
  if (!Number.isInteger(version) || version < 1 || version > CURRENT_SCHEMA_VERSION) {
    return { ok: false, reason: "unknown-version", message: "Unknown schema version." };
  }
  const parse = PARSERS[version];
  if (parse === undefined) {
    return { ok: false, reason: "unknown-version", message: "Unknown schema version." };
  }
  let current = parse(doc);
  if (current === undefined) {
    return { ok: false, reason: "wrong-shape", message: "Profile has the wrong shape." };
  }
  for (let v = version; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = STEPS[v];
    if (step === undefined) {
      return { ok: false, reason: "wrong-shape", message: "No migration for this version." };
    }
    current = step(current);
  }
  return { ok: true, value: current };
}

/** Serialises a profile as pretty-printed JSON for download. */
export function exportProfile(doc: Profile): string {
  return JSON.stringify(doc, null, 2);
}

/**
 * Parses, validates and migrates a profile file. The caller keeps its current
 * profile unless this returns `ok`. Failure messages are fixed text and never
 * echo any part of the input.
 */
export function importProfile(json: string): Result<Profile, ImportProfileFailure> {
  if (typeof json !== "string") {
    return { ok: false, reason: "invalid-json", message: "Not text." };
  }
  if (json.length > MAX_PROFILE_CHARS) {
    return { ok: false, reason: "too-large", message: "Profile file is too large." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: "invalid-json", message: "Profile file is not valid JSON." };
  }
  const result = migrate(parsed);
  if (result.ok) return result;
  return { ok: false, reason: result.reason, message: result.message ?? "Rejected." };
}
