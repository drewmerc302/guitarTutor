/** Checks on what storage gives back: it may be from an older version, damaged, or edited by hand. */

import type { CagedShape, ChordQualityId, ExerciseSettings, IsoDate, ItemStats, Key, KeyMode, Lens, LibraryEntry, NoteName, SavedLens, ScaleId } from "@gt/contracts";
import { emptyLog, isIsoDate } from "@gt/practice";
import { migrate } from "@gt/persistence";
import { chordCount, sheetOf } from "../../import/sheet";
import { timingIn } from "../timing";
import { DEFAULT_SETTINGS } from "../defaults";
import { NAME_MAX_CHARS, clipText, pieceOf, reportOf, type PreparedPiece } from "../host/protocol";
import type { Bookmark, DrillChordShape, DrillOrder, DrillPace, DrillSystem, DrillThing, SongSection } from "../types";
import { readBand } from "../band";
import { readTrainer } from "./drills";
import { readNote } from "../keys";
import { PREPARED_ALONE_VERSION, PREPARED_TIMED_VERSION, PREPARED_VERSION, itemIdOf, type DrillRecipe, type ExerciseRecipe, type GoneItem, type LicksRecipe, type NeckSetup, type ProgressionRecipe, type SavedSetup, type StoredItem } from "./types";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isTuning = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 1 && v.length <= 16 && v.every(isNum);

/** The lens of a recipe, checked the way the profile checks its saved lenses. */
function lensOf(v: unknown): Lens | undefined {
  const doc = { schemaVersion: 1, settings: DEFAULT_SETTINGS, practice: emptyLog(), items: {}, savedLenses: [{ id: "x", name: "x", lens: v }] };
  const r = migrate(doc);
  return r.ok ? r.value.savedLenses[0]?.lens : undefined;
}

function exerciseOf(v: Obj): ExerciseRecipe | undefined {
  const lens = lensOf(v.lens);
  const s = v.settings;
  if (lens === undefined || !isObj(s) || !isTuning(v.tuning) || !isNum(v.capo) || !isNum(v.bpm)) return undefined;
  if (![s.pattern, s.rhythm, s.direction, s.accent, s.picking].every(isStr) || typeof s.legato !== "boolean") return undefined;
  return { kind: "exercise", lens, settings: s as unknown as ExerciseSettings, bpm: v.bpm, tuning: v.tuning, capo: v.capo };
}

const SYSTEMS: readonly unknown[] = ["box", "3nps", "caged"];
const ORDERS: readonly unknown[] = ["fourths", "fifths", "half-steps"];

const CHORD_SHAPES: readonly unknown[] = ["up", "E", "A", "near"] satisfies DrillChordShape[];
const ARPEGGIO_SHAPES: readonly unknown[] = ["up", "C", "A", "G", "E", "D"];
const paceOf = (v: unknown, usual: DrillPace): DrillPace => (v === 1 || v === 2 || v === 4 ? v : usual);

/** The thing a drill through the keys moves, as stored; `undefined` when it is not one. One kept before there was a choice of shape or pace gets the nearest to what it was. */
export function drillThingOf(v: unknown): DrillThing | undefined {
  if (!isObj(v)) return undefined;
  if (v.kind === "lick") return { kind: "lick" };
  if (v.kind === "note") return { kind: "note", ...(isNum(v.string) ? { string: v.string } : {}), pace: paceOf(v.pace, 1) };
  if (v.kind === "chord" && isStr(v.quality)) {
    return { kind: "chord", quality: v.quality as ChordQualityId, shape: CHORD_SHAPES.includes(v.shape) ? (v.shape as DrillChordShape) : "near", ...(v.turn === true ? { turn: true } : {}), pace: paceOf(v.pace, 4) };
  }
  if (v.kind === "arpeggio" && isStr(v.quality)) {
    return { kind: "arpeggio", quality: v.quality as ChordQualityId, shape: ARPEGGIO_SHAPES.includes(v.shape) ? (v.shape as CagedShape | "up") : "E", pace: paceOf(v.pace, 2) };
  }
  if (v.kind === "scale" && isStr(v.scale) && SYSTEMS.includes(v.system) && isStr(v.position)) {
    return { kind: "scale", scale: v.scale as ScaleId, system: v.system as DrillSystem, position: v.position, pace: paceOf(v.pace, 2) };
  }
  return undefined;
}

function drillOf(v: Obj): DrillRecipe | undefined {
  const thing = drillThingOf(v.thing);
  const start = v.start;
  if (thing === undefined || !ORDERS.includes(v.order)) return undefined;
  if (!isObj(start) || !isStr(start.letter) || !isNum(start.accidental) || !isStr(v.mode)) return undefined;
  if (!isNum(v.bpm) || !isTuning(v.tuning) || !isNum(v.capo)) return undefined;
  return {
    kind: "drill",
    thing,
    order: v.order as DrillOrder,
    start: start as unknown as NoteName,
    mode: v.mode as KeyMode,
    bpm: v.bpm,
    tuning: v.tuning,
    capo: v.capo,
  };
}

/** How many parts a solo can have. */
const PARTS_MAX = 64;
function licksOf(v: Obj): LicksRecipe | undefined {
  const tonic = readNote(v.tonic);
  const { parts } = v;
  if (tonic === undefined || !Array.isArray(parts) || parts.length === 0 || parts.length > PARTS_MAX || !parts.every((p) => p === null || isStr(p))) return undefined;
  if (!isNum(v.bpm) || !isTuning(v.tuning) || !isNum(v.capo)) return undefined;
  return { kind: "licks", tonic, bpm: v.bpm, parts: parts as (string | null)[], place: v.place === 3 || v.place === 4 ? v.place : 1, tuning: v.tuning, capo: v.capo };
}

const isShape = (v: unknown, strings: number): v is (number | null)[] =>
  Array.isArray(v) && v.length === strings && v.some((f) => f !== null) && v.every((f) => f === null || (isNum(f) && Number.isInteger(f) && f >= 0 && f <= 24));

function progressionOf(v: Obj): ProgressionRecipe | undefined {
  if (!isObj(v.key) || !isObj(v.key.tonic) || !isStr(v.key.tonic.letter) || !isNum(v.key.tonic.accidental) || !isStr(v.key.mode)) return undefined;
  if (!Array.isArray(v.chords) || v.chords.length === 0 || v.chords.length > 200) return undefined;
  if (!isStr(v.patternId) || !isNum(v.bpm) || !isTuning(v.tuning) || !isNum(v.capo)) return undefined;
  const chords: ProgressionRecipe["chords"] = [];
  for (const c of v.chords as unknown[]) {
    if (!isObj(c) || !isStr(c.name) || !isNum(c.bars) || (c.voicing !== null && !isNum(c.voicing))) return undefined;
    // A shape that makes no sense in the tuning is left out: the chord is then played by its index.
    const frets = isShape(c.frets, v.tuning.length) ? { frets: c.frets } : {};
    chords.push({ name: c.name, bars: c.bars, voicing: c.voicing, ...frets });
  }
  // A band that makes no sense is left out: the strumming is then heard alone.
  const band = readBand(v.band);
  return { kind: "progression", key: v.key as unknown as Key, chords, patternId: v.patternId, bpm: v.bpm, tuning: v.tuning, capo: v.capo, ...(band === undefined ? {} : { band }), ...(isObj(v.page) ? { page: v.page } : {}) };
}

const isStrings = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((s) => isNum(s) && Number.isInteger(s) && s >= 1 && s <= 16);

function neckOf(v: unknown): NeckSetup | undefined {
  if (!isObj(v) || !isNum(v.index) || !Number.isInteger(v.index) || v.index < 0) return undefined;
  if (v.strings !== "all" && !isStrings(v.strings)) return undefined;
  if (v.inversion !== 0 && v.inversion !== 1 && v.inversion !== 2) return undefined;
  if (v.lowest !== "any" && !isNum(v.lowest)) return undefined;
  return { index: v.index, strings: v.strings, inversion: v.inversion, compare: v.compare !== false, ...(isNum(v.pair) ? { pair: v.pair } : {}), lowest: v.lowest, chart: v.chart === true };
}

/** What a drill was set up with; a part that makes no sense is left out. */
function setupOf(v: unknown): SavedSetup | undefined {
  if (!isObj(v)) return undefined;
  const lens = v.lens === undefined ? undefined : lensOf(v.lens);
  const neck = neckOf(v.neck);
  const trainer = readTrainer(v.trainer);
  return { ...(lens === undefined ? {} : { lens }), ...(neck === undefined ? {} : { neck }), ...(isStr(v.pattern) ? { pattern: v.pattern } : {}), ...(trainer === null ? {} : { trainer }) };
}

/** The most bookmarks a song keeps, and the longest name of one. */
export const BOOKMARKS_MAX = 100;
export const BOOKMARK_NAME_MAX = 60;

/** The name of a bookmark as it is kept: cleaned as titles are, trimmed, and cut to length; `""` when nothing is left. */
export const bookmarkName = (text: string): string => clipText(text.trim(), BOOKMARK_NAME_MAX).trim();

const isBar = (v: unknown): v is number => isNum(v) && Number.isSafeInteger(v) && v >= 1;

/** The bookmarks of a song: one that makes no sense is left out, and so is a loop that makes none. */
function bookmarksOf(v: unknown): Bookmark[] {
  if (!Array.isArray(v)) return [];
  const out: Bookmark[] = [];
  const seen = new Set<string>();
  for (const b of v as unknown[]) {
    if (out.length >= BOOKMARKS_MAX) break;
    if (!isObj(b) || !isStr(b.id) || b.id === "" || seen.has(b.id) || !isStr(b.name) || !isBar(b.bar) || !isStr(b.trackId) || b.trackId === "") continue;
    const name = bookmarkName(b.name);
    if (name === "") continue;
    seen.add(b.id);
    const l = b.loop;
    const loop = isObj(l) && isBar(l.from) && isBar(l.to) && l.to >= l.from ? { loop: { from: l.from, to: l.to } } : {};
    out.push({ id: b.id, name, bar: b.bar, trackId: b.trackId, ...loop });
  }
  return out;
}

/** The most sections a song keeps. */
const SECTIONS_MAX = 1000;

/** The sections of a song: one that makes no sense or is out of order is left out. `undefined` when there is no list, so that the piece is asked again. */
function sectionsOf(v: unknown): SongSection[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SongSection[] = [];
  for (const s of v as unknown[]) {
    if (out.length >= SECTIONS_MAX) break;
    if (!isObj(s) || !isStr(s.name) || !isBar(s.bar) || s.bar <= (out[out.length - 1]?.bar ?? 0)) continue;
    const name = bookmarkName(s.name);
    if (name !== "") out.push({ name, bar: s.bar });
  }
  return out;
}

/** The sections named by the bars of a timeline, as they are kept. */
export function sectionsIn(bars: readonly { section?: string }[]): SongSection[] {
  return sectionsOf(bars.map((b, i) => ({ name: b?.section, bar: i + 1 }))) ?? [];
}

/** A library item, or `undefined` when it is not one. */
export function storedItemOf(v: unknown): StoredItem | undefined {
  if (!isObj(v)) return undefined;
  if (v.kind === "song") {
    const e = v.entry;
    const report = reportOf(v.report);
    if (!isObj(e) || report === undefined || !isStr(e.id) || e.id === "" || !isStr(e.title) || !isNum(e.size) || !isIsoDate(e.addedOn)) return undefined;
    if (e.trackId !== null && !isStr(e.trackId)) return undefined;
    const entry: LibraryEntry = {
      id: e.id,
      title: clipText(e.title, NAME_MAX_CHARS),
      ...(isStr(e.artist) ? { artist: clipText(e.artist, NAME_MAX_CHARS) } : {}),
      format: report.format,
      size: e.size,
      addedOn: e.addedOn as IsoDate,
      trackId: e.trackId,
    };
    const hash = isStr(v.hash) && /^[0-9a-f]+-[0-9a-f]{16}$/.test(v.hash) ? { hash: v.hash } : {};
    const bookmarks = bookmarksOf(v.bookmarks);
    const sections = sectionsOf(v.sections);
    const sheet = sheetOf(v.sheet);
    const timing = sheet === undefined ? undefined : timingIn(v.timing, chordCount(sheet));
    return {
      kind: "song",
      entry,
      report,
      fileName: isStr(v.fileName) ? v.fileName : entry.title,
      ...hash,
      ...(v.trackPending === true ? { trackPending: true as const } : {}),
      ...(v.named === true ? { named: true as const } : {}),
      ...(bookmarks.length === 0 ? {} : { bookmarks }),
      ...(sections === undefined ? {} : { sections }),
      ...(isNum(v.bars) && v.bars > 0 ? { bars: v.bars } : {}),
      ...(sheet === undefined ? {} : { sheet }),
      ...(timing === undefined ? {} : { timing }),
    };
  }
  // A drill through the keys is kept with the exercises, and so are the licks.
  const drill = v.kind === "exercise" && isObj(v.recipe) && v.recipe.kind === "drill";
  const licks = v.kind === "exercise" && isObj(v.recipe) && v.recipe.kind === "licks";
  if ((v.kind !== "exercise" && v.kind !== "progression") || !isObj(v.recipe) || (v.recipe.kind !== v.kind && !drill && !licks)) return undefined;
  if (!isStr(v.id) || v.id === "" || !isStr(v.title) || !isIsoDate(v.addedOn)) return undefined;
  const recipe = drill ? drillOf(v.recipe) : licks ? licksOf(v.recipe) : v.kind === "exercise" ? exerciseOf(v.recipe) : progressionOf(v.recipe);
  if (recipe === undefined) return undefined;
  const setup = setupOf(v.setup);
  return { kind: v.kind, id: v.id, title: clipText(v.title, NAME_MAX_CHARS), addedOn: v.addedOn as IsoDate, recipe, ...(setup === undefined ? {} : { setup }), ...(v.named === true ? { named: true } : {}) };
}

/** A saved lens or the practice figures of an item, checked the way the profile checks its own. */
function inProfile(part: { items?: unknown; savedLenses?: unknown }): { lens: SavedLens | undefined; stats: ItemStats | undefined } {
  const r = migrate({ schemaVersion: 1, settings: DEFAULT_SETTINGS, practice: emptyLog(), items: {}, savedLenses: [], ...part });
  return { lens: r.ok ? r.value.savedLenses[0] : undefined, stats: r.ok ? r.value.items.x : undefined };
}

/** A deleted thing that can still be put back, or `undefined` when it is not one. */
export function goneItemOf(v: unknown): GoneItem | undefined {
  if (!isObj(v) || v.kind !== "gone" || !isStr(v.id) || !isNum(v.at) || !isObj(v.was)) return undefined;
  if (v.was.kind === "lens") {
    const { lens } = inProfile({ savedLenses: [v.was.lens] });
    return lens === undefined || lens.id !== v.id ? undefined : { kind: "gone", id: v.id, at: v.at, was: { kind: "lens", lens } };
  }
  const was = storedItemOf(v.was);
  if (was === undefined || itemIdOf(was) !== v.id) return undefined;
  const { stats } = v.stats === undefined ? {} : inProfile({ items: { x: v.stats } });
  return { kind: "gone", id: v.id, at: v.at, was, ...(stats === undefined ? {} : { stats }) };
}

/** A prepared piece of this version and track, or `undefined`: the piece is then made again from the file. `alone` when the song has no other track, `timed` when its timing is known. */
export function storedPieceOf(v: unknown, trackId: string, alone = false, timed = true): PreparedPiece | undefined {
  if (!isObj(v) || v.trackId !== trackId) return undefined;
  const good = v.version === PREPARED_VERSION || (timed && (v.version === PREPARED_TIMED_VERSION || (alone && v.version === PREPARED_ALONE_VERSION)));
  return good ? pieceOf(v.piece) : undefined;
}

/** The bytes of a file, or `undefined`. */
export function storedFileOf(v: unknown): Uint8Array<ArrayBuffer> | undefined {
  return v instanceof Uint8Array ? new Uint8Array(v) : undefined;
}
