/** The library: imported songs, saved exercises, progressions and lenses, and the
import that fills it. */

import type { ImportFailure, ImportReport, IsoDate, ItemStats, Lens, SavedLens, ScoreFormat } from "@gt/contracts";
import { positions } from "@gt/fretboard";
import { PROFILE_LIMITS } from "@gt/persistence";
import { localDay } from "@gt/practice";
import type { ChordSheet } from "@gt/pdftab";
import { METRIC_CLOCK_MIN_CONFIDENCE, importVM } from "@gt/viewmodels";
import type { CopiedItem } from "./copy";
import { OK, instrumentOf, refuse, type Core } from "./core";
import type { Explorer } from "./explore";
import { MAX_FILE_BYTES, NAME_MAX_CHARS, clipText, type PreparedPiece } from "./host/protocol";
import { PDF_NOTE_PREFIX } from "../import/pdf";
import { drillPiece } from "./drill";
import { hashBytes } from "../import/hash";
import { SHEET_REPORT } from "../import/sheet";
import { demoSheetOf } from "./demoSheet";
import { BROKEN_RHYTHM, barCount, isBroken, isDoubtful, mayBeBroken } from "./doubts";
import { exercisePiece, progressionPiece } from "./make";
import { oneText } from "./oneText";
import { placeIn, type Loaded, type OpenResult } from "./play";
import { LISTS_NOTE, calledList, joinedLists, listName, listsIn, type KeptList } from "./lists";
import { REPLACED, createReader, type Reader } from "./reader";
import { likeness } from "./likeness";
import { namesOf, type SongNames } from "./names";
import { find, searchedOf, type Searched } from "./search";
import type { SheetSong } from "./song";
import { songKey } from "./songKey";
import { withoutAudio } from "./zip";
import type { SongTiming } from "./timing";
import { frontIn, frontOf } from "./front";
import { createMemo, createView, type View } from "./store";
import { pickTrack, playableCount, trackRows } from "./trackChoice";
import { PREPARED_VERSION, itemIdOf, type GoneItem, type LicksRecipe, type MadeItem, type ProgressionRecipe, type SongItem, type StoredItem } from "./storage/types";
import { BOOKMARKS_MAX, goneItemOf, sectionsIn, storedFileOf, storedItemOf, storedPieceOf } from "./storage/validate";
import { LENSES_FULL, typed } from "./typed";
import type { Bookmark, DeletedRow, ItemKind, LibraryCommands, LibraryFront, LibraryRow, LibraryState, Outcome, RowBookmark, Screen, SheetRow, SongList, SongSort } from "./types";
import { SAVED_SORTS, SONG_SORTS } from "./types";

const FORMAT_NAMES: Record<ScoreFormat, string> = {
  gp3: "Guitar Pro 3",
  gp4: "Guitar Pro 4",
  gp5: "Guitar Pro 5",
  gpx: "Guitar Pro 6",
  gp: "Guitar Pro",
  musicxml: "MusicXML",
  alphatex: "Text tab",
  pdf: "PDF",
};
const KIND_NAMES: Record<Exclude<ItemKind, "song">, string> = { exercise: "Exercise", progression: "Progression", lens: "Saved view" };

/** Whether it is a progression with a page of its own to open on: not one chord, or its triads, drilled on the neck, which keeps its very shapes. */
const hasPage = (recipe: ProgressionRecipe): boolean => recipe.page !== undefined || recipe.chords.every((c) => c.frets === undefined);
/** What an item is to the player: a drill on a chord is an exercise, though it is made as a progression is. */
const kindOf = (item: MadeItem): MadeItem["kind"] => (item.recipe.kind === "progression" && !hasPage(item.recipe) ? "exercise" : item.kind);

const texts = new WeakMap<object, string>();
/** The text of something that does not change once it is made, worked out once. */
function textOf(value: object): string {
  const known = texts.get(value);
  if (known !== undefined) return known;
  const text = oneText(value);
  texts.set(value, text);
  return text;
}

/** Whether an item was saved with the same recipe and set-up. One from before the set-up was kept has its recipe alone to go by. */
function sameAs({ recipe, setup }: Pick<MadeItem, "recipe" | "setup">): (x: StoredItem) => boolean {
  const [made, set] = [oneText(recipe), oneText(setup ?? {})];
  return (x) => x.kind !== "song" && textOf(x.recipe) === made && (x.setup === undefined || textOf(x.setup) === set);
}

type Refused = Extract<Outcome, { ok: false }>;
/** The id of the demo piece. It sorts as the oldest item, so that the player's own files come first. */
export const DEMO_ID = "0-demo-amazing-grace";
/** The ids of the chord sheets that come with the app begin with this: they are after the demo piece in the list. */
const DEMO_SHEETS = "0-demo-a-";
const isDemo = (id: string): boolean => id === DEMO_ID || id.startsWith(DEMO_SHEETS);
/** The demo piece the app came with before this one. */
const OLD_DEMO_ID = "0-demo-minor-blues-in-b";
/** How many items a page of the library offers to go on with. */
const LAST_SHOWN = { songs: 3, saved: 3 } as const;
/** How many names are offered when a search finds nothing. */
const CLOSEST_SHOWN = 3;

const GONE = refuse("not-found", "That is no longer here.");
const NO_MARKS: readonly Bookmark[] = [];

/** A song's bookmarks, by bar, and its sections, as its row shows them. */
function rowMarks(item: SongItem): { bookmarks?: readonly RowBookmark[]; sections?: LibraryRow["sections"] } {
  const sections = item.sections === undefined || item.sections.length === 0 ? {} : { sections: item.sections };
  if (item.bookmarks === undefined || item.bookmarks.length === 0) return sections;
  const tracks = trackRows(item.report, null);
  const several = tracks.filter((t) => t.choosable).length > 1;
  const marks = item.bookmarks.map((b) => ({ ...b, track: several ? (tracks.find((t) => t.id === b.trackId)?.name ?? null) : null }));
  return { ...sections, bookmarks: marks.sort((a, b) => a.bar - b.bar) };
}

const sheetChords = new WeakMap<ChordSheet, readonly string[]>();
/** The chords of a sheet, each once, in the order they come. */
function chordsOf(sheet: ChordSheet): readonly string[] {
  const known = sheetChords.get(sheet);
  if (known !== undefined) return known;
  const names = [...new Set(sheet.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.name))))];
  sheetChords.set(sheet, names);
  return names;
}

type SavedFacts = Pick<LibraryRow, "tempo" | "frets" | "changes">;

/** The frets a lens is held to; nothing for one that shows the whole neck, or whose place cannot be found. */
function fretsOf({ position, chord, key, scale }: Lens, tuning: readonly number[], capo: number): Pick<SavedFacts, "frets"> {
  const inst = instrumentOf(tuning, capo);
  if (position === undefined || inst === undefined) return {};
  const { system, id, loFret, hiFret, octave = 0 } = position;
  if (system === "window") return loFret === undefined || hiFret === undefined ? {} : { frets: { from: loFret, to: hiFret } };
  // The other places are those of a scale.
  if (chord !== undefined && scale === undefined) return {};
  const found = positions(inst, key.tonic, scale ?? key.mode, system);
  const place = found.ok ? found.value.find((p) => p.id === id) : undefined;
  return place === undefined ? {} : { frets: { from: Math.max(0, place.loFret + 12 * octave), to: Math.min(inst.frets, place.hiFret + 12 * octave) } };
}

function readFacts(made: MadeItem["recipe"] | SavedLens): SavedFacts {
  // A view from before the tuning was kept with it has no frets that are sure.
  if (!("kind" in made)) return made.tuning === undefined ? {} : fretsOf(made.lens, made.tuning, made.capo ?? 0);
  const tempo = { tempo: made.bpm };
  // A drill through the keys goes all over the neck, and a lick has its frets on its page.
  if (made.kind === "drill" || made.kind === "licks") return tempo;
  if (made.kind === "exercise") return { ...tempo, ...fretsOf(made.lens, made.tuning, made.capo) };
  if (hasPage(made)) return { ...tempo, changes: made.chords.map((c) => c.name).filter((name, i, all) => name !== all[i - 1]) };
  // One chord, or its triads: the shapes themselves.
  const held = made.chords.flatMap((c) => (c.frets ?? []).filter((f) => f !== null));
  return held.length === 0 ? tempo : { ...tempo, frets: { from: Math.min(...held), to: Math.max(...held) } };
}

const madeFacts = new WeakMap<object, SavedFacts>();
/** What tells something saved from its neighbors, worked out once for each recipe or view: neither changes once it is made. */
function factsOf(made: MadeItem["recipe"] | SavedLens): SavedFacts {
  const known = madeFacts.get(made);
  if (known !== undefined) return known;
  const facts = readFacts(made);
  madeFacts.set(made, facts);
  return facts;
}

const TEXTS = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const byText = (a: string, b: string): number => TEXTS.compare(a, b);
/** The songs, or what was saved, in the order asked for, or in that order `turned` around; they come newest first, and those that are equal stay so. `lately` tells those of one day apart. */
function sorted(songs: readonly LibraryRow[], sort: SongSort, lately: readonly string[], turned = false): readonly LibraryRow[] {
  const way = turned ? -1 : 1;
  if (sort === "added") return turned ? [...songs].reverse() : songs;
  if (sort === "title") return [...songs].sort((a, b) => way * byText(a.title, b.title));
  // Songs that name no artist are after those that do, either way around; so are, below, those that were never played.
  if (sort === "artist") return [...songs].sort((a, b) => Number((a.artist ?? "") === "") - Number((b.artist ?? "") === "") || way * byText(a.artist ?? "", b.artist ?? "") || byText(a.title, b.title));
  const place = new Map(lately.map((id, i) => [id, i]));
  const at = (r: LibraryRow): number => place.get(r.id) ?? lately.length;
  return [...songs].sort((a, b) => Number(a.lastPlayed === null) - Number(b.lastPlayed === null) || way * ((b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? "") || at(a) - at(b)));
}

const readRows = new WeakMap<LibraryRow, Searched>();
/** What a search reads of a row: its names, and the days it shows. */
function searched(r: LibraryRow): Searched {
  const known = readRows.get(r);
  if (known !== undefined) return known;
  const days = [r.lastPlayed, r.demo === true ? null : r.added].filter((d): d is IsoDate => typeof d === "string");
  const read = searchedOf([r.title, r.artist ?? "", ...(r.bookmarks ?? []).map((b) => b.name)], days);
  readRows.set(r, read);
  return read;
}

export interface LibraryDeps {
  explorer: Explorer;
  /** Loads a piece into the player and shows it. */
  play(loaded: Loaded): void;
  /** Opens an item in the player by id. */
  openInPlayer(id: string): Promise<Outcome>;
  /** Puts a song that is a chord sheet up in Practice. */
  openSheet(id: string): Outcome;
  /** Puts a saved progression up on its page in Practice. */
  openProgression(item: MadeItem, recipe: ProgressionRecipe): Outcome;
  /** Puts a saved exercise back on its page in Practice, as it was set up; `null` for one that was saved before that was kept. */
  openExercise(item: MadeItem): Outcome | null;
  /** Puts a saved lick, or a solo from them, back on its page. */
  openLicks(recipe: LicksRecipe): Outcome;
  /** An item was renamed (what it is called now) or removed (`null`). */
  onItemChanged(id: string, names: SongNames | null): void;
}

export interface Library extends View<LibraryState, LibraryCommands> {
  load(): Promise<void>;
  /** What a saved copy holds of the Library: every song and saved item with the file of each song, and the demo songs that were deleted. */
  gather(): Promise<{ items: CopiedItem[]; goneDemos: string[] }>;
  /**
   * Puts the items of a saved copy in, each in the place of the one that is the same: by its id, or a song of the very same
   * file, whose bookmarks go along. What only this device has stays. Answers with the ids that went and what stands for
   * them now. For lack of room nothing changes.
   */
  takeIn(items: readonly CopiedItem[], goneDemos: readonly string[]): Promise<{ ok: true; replaced: ReadonlyMap<string, string> } | Refused>;
  /** Puts the lists of a saved copy, as its note has them, together with those that are here. `replaced` is what `takeIn` answered with. */
  takeLists(note: string, replaced: ReadonlyMap<string, string>): void;
  /** Another tab may have changed the lists: they are read again. */
  rereadLists(): void;
  /** Reads an item for the player, in this track of it. Once `wanted` says no, the track is not made the song's own. */
  open(id: string, trackId?: string, wanted?: () => boolean): Promise<OpenResult>;
  /** The song with this id that has a chord sheet; `null` when there is none, `undefined` while the Library is still being read. */
  sheet(id: string): SheetSong | null | undefined;
  /** Every song that has a chord sheet, by title. */
  sheets(): readonly SheetRow[];
  /** Keeps how long the chords of a song last; `null` forgets it. */
  setTiming(id: string, timing: SongTiming | null): void;
  /** The bookmarks of a song, the same list until they change; `null` when the item is not a song. */
  bookmarks(id: string): readonly Bookmark[] | null;
  /** Changes the bookmarks of a song and writes it; false when there is no such song. */
  setBookmarks(id: string, change: (marks: readonly Bookmark[]) => readonly Bookmark[]): boolean;
  /** Adds what was made in Practice. When the very same was saved before, nothing is added and its title comes back. */
  add(item: MadeItem, named?: boolean): string | null;
  /** The id of the item that is just like this one, if it was saved before. */
  savedAs(item: Pick<MadeItem, "recipe" | "setup">): string | undefined;
  /** What was made in Practice, by its id. */
  made(id: string): MadeItem | undefined;
  /** Whether an item was saved just as this is. */
  isAs(item: MadeItem, now: Pick<MadeItem, "recipe" | "setup">): boolean;
  /** Puts an item in the place of the one with its id and writes it; nothing when that is gone. */
  update(item: MadeItem): void;
  /** Every saved progression that has a page of its own to open on, by title. */
  progressions(): readonly { readonly id: string; readonly title: string }[];
  /** Titles of everything that can be played, by id. */
  titles(): ReadonlyMap<string, string>;
  /** Resolves when every write so far is done. */
  settled(): Promise<void>;
  /** Ends the work of the readers. */
  dispose(): void;
}

/** The most a file may have with audio in it; without it, a file has `MAX_FILE_BYTES` at most. */
const MAX_WITH_AUDIO = 8 * MAX_FILE_BYTES;
const MAY_HAVE_AUDIO = /\.gp$/i;

/** A file that was read and can be added. */
interface ReadFile {
  readonly fileName: string;
  readonly report: ImportReport;
  /** The file as it is kept: without the audio in it. */
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** The size and the hash of the file as it came: by these it is known when it comes again. */
  readonly came: { readonly size: number; readonly hash: string };
  /** `null` for a chord sheet, which has no track. */
  readonly trackId: string | null;
  readonly sheet?: ChordSheet;
  /** The player chose a track, or was shown the list: it is not only the pick (UX-13a). */
  readonly trackTouched: boolean;
  readonly title: string;
  readonly artist: string | null;
  /** Its names are those of the folders it was in, which the player gave. */
  readonly named?: true;
}

/** The file being imported, and how far it is. */
type Import =
  | { readonly at: "idle" }
  | { readonly at: "reading"; readonly fileName: string }
  | ({ readonly at: "ready" } & ReadFile)
  /** Accepted: its track is being prepared. */
  | ({ readonly at: "preparing" } & ReadFile)
  /**
   * Accepted: it is being written to the storage. `left` says that the importer has gone on from it meanwhile, and why:
   * canceled, it is not to be added after all; replaced by a newer file, it is added but not opened.
   */
  | ({ readonly at: "storing"; left?: "canceled" | "replaced" } & ReadFile)
  /** `words` is what the reader of the file says of the failure, when it has words of its own (a PDF). */
  | { readonly at: "failed"; readonly fileName: string; readonly failure: ImportFailure | null; readonly words: string | null };

type In<At extends Import["at"]> = Extract<Import, { at: At }>;

const IDLE: Import = { at: "idle" };

/**
 * What the screens read of the import. The view model carries the reader's own words, marked as the PDF reader's, for
 * a refusal that has them.
 */
function pictureOf(state: Import): LibraryState["importing"] {
  const none = { status: "idle", failure: null, report: null, selectedTrackId: null } as const;
  const still = { canAccept: false, saving: false };
  switch (state.at) {
    case "idle":
      return { fileName: null, vm: importVM(none), ...still };
    case "reading":
      return { fileName: state.fileName, vm: importVM({ ...none, status: "reading" }), ...still };
    case "failed": {
      const vm = importVM({ ...none, status: "failed", failure: state.failure });
      return { fileName: state.fileName, vm: state.words === null ? vm : { ...vm, message: `${PDF_NOTE_PREFIX}${state.words}` }, ...still };
    }
    case "ready":
    case "preparing":
    case "storing": {
      const saving = state.at !== "ready";
      return { fileName: state.fileName, vm: importVM({ status: "done", failure: null, report: state.report, selectedTrackId: state.trackId }), canAccept: !saving, saving };
    }
  }
}

/** How long a deleted item can be put back, ms. */
const KEPT_DELETED_MS = 30 * 24 * 60 * 60 * 1000;

/** The rows with the names nearest to what was typed, best first; of the versions of a song, one. */
const closestTo = (words: string, rows: readonly LibraryRow[]): readonly LibraryRow[] =>
  [...new Map(rows.map((r) => [songKey(r), r])).values()]
    .map((row) => ({ row, score: Math.max(likeness(words, row.title), likeness(words, row.artist ?? ""), likeness(words, `${row.title} ${row.artist ?? ""}`)) }))
    .filter((r) => r.score >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, CLOSEST_SHOWN)
    .map((r) => r.row);

/** Ids carry the time they were made. */
const byAge = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

const titleOf = (item: StoredItem): string => (item.kind === "song" ? item.entry.title : item.title);
const calledOf = (item: StoredItem): SongNames => ({ title: titleOf(item), artist: item.kind === "song" ? (item.entry.artist ?? null) : null });
/** The song under these names. */
function calledSong(item: SongItem, { title, artist }: SongNames): SongItem {
  const entry = { ...item.entry, title };
  delete entry.artist;
  return { ...item, entry: artist === null ? entry : { ...entry, artist } };
}
/** An item with the names its file gives it, where it was added before they were read from there; the same one when there is nothing to change. What the player typed stays. */
function wellNamed(item: StoredItem): StoredItem {
  if (item.kind !== "song" || item.named === true || isDemo(item.entry.id)) return item;
  const now = calledOf(item);
  const names = namesOf(item.fileName, now);
  return names.title === now.title && names.artist === now.artist ? item : calledSong(item, names);
}
/** A file name every system takes: `stem` may come from a file or a person and holds anything. */
export function fileNameOf(stem: string, extension: string): string {
  const safe = stem
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\p{C}]/gu, "")
    .replace(/^[\s.]+/u, "")
    .slice(0, 100)
    .replace(/[\s.\p{Cs}]+$/u, "");
  return `${safe || "guitar-tutor"}${extension}`;
}

/** The name a song leaves with: the one its file came with, made safe. */
export function songFileName(fileName: string): string {
  const extension = /\.[a-z0-9]{1,10}$/iu.exec(fileName)?.[0] ?? "";
  return fileNameOf(fileName.slice(0, fileName.length - extension.length), extension);
}

export function createLibrary(core: Core, deps: LibraryDeps): Library {
  const { storage } = core;
  /** One reader for each thing that is read, so that none of them ends another (`reader.ts`). */
  const newReader = (): Reader => createReader(core.deps.readerHosts(), () => core.deps.clock.perfNow());
  const importReader = newReader();
  const songReader = newReader();
  const demoReader = newReader();
  const memo = createMemo();
  let status: LibraryState["status"] = "loading";
  /** The Library on its way out of the storage; it never fails. */
  let reading: Promise<void> | undefined;
  let items: readonly StoredItem[] = [];
  let search = "";
  let kind: ItemKind | null = null;
  const keptSort = core.kept("song-sort");
  const keptSavedSort = core.kept("saved-sort");
  /** An order as it is kept: its name, and a word after it when it is turned around. */
  const orderIn = <S extends SongSort>(text: string | null, sorts: readonly S[]): { sort: S | "added"; turned: boolean } => {
    const [order, way] = (text ?? "").split(" ");
    return { sort: sorts.find((x) => x === order) ?? "added", turned: way === "turned" };
  };
  let { sort, turned }: { sort: SongSort; turned: boolean } = orderIn(keptSort.read(), SONG_SORTS);
  let savedSort: LibraryState["savedSort"] = orderIn(keptSavedSort.read(), SAVED_SORTS);
  const keptLists = core.kept(LISTS_NOTE);
  let lists = listsIn(keptLists.read());
  const keptList = core.kept("song-list");
  /** The list that is shown. */
  let showing: string | null = lists.find((l) => l.id === keptList.read())?.id ?? null;
  let message: string | null = null;
  /** The import. Only the functions under "The moves of an import" set it. */
  let incoming: Import = IDLE;
  /** The demo piece on its way in. */
  let demoComing: Promise<Outcome> | undefined;
  let writes: Promise<unknown> = Promise.resolve();
  /** What was deleted and can still be put back, last deleted first. */
  let deleted: readonly GoneItem[] = [];
  /** The last thing deleted in this visit, for its Undo: the row it had, or the ids that went together under an id of their own. */
  let lastGone: { id: string; row: LibraryRow; ids: readonly string[] } | null = null;
  /** Settles once every song in the Library has the hash of its file (UX-13c): items stored before there were hashes get theirs after the list is shown. */
  let hashing: Promise<void> = Promise.resolve();
  /** Settles after that, once every song that can has its sections too. */
  let filling: Promise<void> = Promise.resolve();

  /** Remembers a write so that a flush can wait for it. */
  function write(p: Promise<void>): Promise<void> {
    writes = Promise.all([writes, p.catch(() => undefined)]);
    return p;
  }

  // -------------------------------------------------------------------------
  // Files

  /** The track a file is added on: the session's pick, and one that can be played. */
  function playedTrackOf(report: ImportReport): string | null {
    const picked = pickTrack(report);
    if (report.tracks.some((t) => t.id === picked && !t.isPercussion)) return picked;
    return report.tracks.find((t) => !t.isPercussion)?.id ?? null;
  }

  /** The track of a song was asked about or chosen: it is no longer only the pick (UX-13a). */
  async function settleTrack(id: string): Promise<void> {
    const now = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
    if (now === undefined || now.trackPending !== true) return;
    const next = settledOf(now);
    items = items.map((x) => (x === now ? next : x));
    await write(storage.putItem(next));
  }

  /** The song without the mark that its track was only the pick. */
  function settledOf(item: SongItem): SongItem {
    const next = { ...item };
    delete next.trackPending;
    return next;
  }

  async function openSong(item: SongItem, wanted: string | undefined, still: () => boolean): Promise<OpenResult> {
    const { entry, report } = item;
    if (item.sheet !== undefined) return refuse("chord-sheet", "This is a chord sheet. It is played in Practice: open it from your songs.");
    const trackId = wanted ?? entry.trackId ?? pickTrack(report);
    const track = report.tracks.find((t) => t.id === trackId && !t.isPercussion);
    if (trackId === null || track === undefined) return refuse("no-such-track", "That track is not in this file.");
    if (wanted !== undefined && !trackRows(report, null).some((t) => t.id === wanted && t.choosable)) return refuse("no-notes", "That track has no notes to play.");
    // A file added with others asks which track the first time it is played, and is not asked again (UX-13a).
    const asks = item.trackPending === true && wanted === undefined;
    const loadedOf = (piece: PreparedPiece): OpenResult => ({
      ok: true,
      loaded: { itemId: entry.id, kind: "song", title: entry.title, artist: entry.artist ?? null, piece, song: { report, trackId }, ...(asks ? { askTrack: true } : {}) },
    });
    const saved = trackId === entry.trackId ? storedPieceOf(await storage.loadPiece(entry.id), trackId, report.tracks.length === 1, track.confidence.timing >= METRIC_CLOCK_MIN_CONFIDENCE) : undefined;
    if (saved !== undefined) {
      if (item.trackPending === true) await settleTrack(item.entry.id);
      keepSections(entry.id, saved);
      return loadedOf(saved);
    }
    const bytes = storedFileOf(await storage.loadFile(entry.id));
    if (bytes === undefined) return refuse("file-missing", "The file of this song is missing. Import it again.");
    const r = await songReader.prepare(bytes, item.fileName, trackId);
    if (!r.ok) return r;
    if (!still()) return REPLACED;
    const now = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === entry.id);
    if (now === undefined) return GONE;
    const next: SongItem = { ...settledOf(now), entry: { ...now.entry, trackId }, sections: now.sections ?? sectionsIn(r.piece.timeline.bars), bars: barCount(r.piece.timeline.bars) };
    items = items.map((x) => (x === now ? next : x));
    void write(storage.putItem(next, undefined, { version: PREPARED_VERSION, trackId, piece: r.piece }));
    return loadedOf(r.piece);
  }

  async function open(id: string, trackId?: string, wanted: () => boolean = () => true): Promise<OpenResult> {
    const item = items.find((x) => itemIdOf(x) === id);
    if (item === undefined) return GONE;
    if (item.kind === "song") return openSong(item, trackId, wanted);
    const { recipe, title } = item;
    if (recipe.kind === "licks") return refuse("on-its-page", "This is played on the page of the licks. Open it from your saved practice.");
    const made = recipe.kind === "exercise" ? exercisePiece(recipe) : recipe.kind === "drill" ? drillPiece(recipe, title) : progressionPiece(recipe, title);
    return made.ok ? { ok: true, loaded: { itemId: id, kind: item.kind, title, artist: null, piece: made.value, song: null } } : made;
  }

  // -------------------------------------------------------------------------
  // State

  /** Whether the track of a song that Play opens has no timing (play.ts): a chord sheet is played in Practice, which has its own. */
  function isSilent({ sheet, report, entry }: SongItem): boolean {
    const { confidence } = report.tracks.find((t) => t.id === entry.trackId) ?? report;
    return sheet === undefined && confidence.timing < METRIC_CLOCK_MIN_CONFIDENCE;
  }

  /** Whether the rhythm of a song's file is broken, as far as it is known how many bars it has. */
  const hasBrokenRhythm = ({ sheet, report, entry, bars }: SongItem): boolean => sheet === undefined && bars !== undefined && isBroken(report, entry.trackId, bars);

  /** The row of an item with its practice figures and the place it was left at. */
  function itemRow(item: StoredItem, s: ItemStats | undefined, place: ReturnType<typeof core.places>[string] | null): LibraryRow {
    const id = itemIdOf(item);
    const shared = { id, kind: item.kind, title: titleOf(item), bestBpm: s?.bestBpm ?? null, lastPlayed: s?.lastPlayed ?? null, added: item.kind === "song" ? item.entry.addedOn : item.addedOn };
    // Past the first bar only: at the first there is nothing to say.
    const left = place === null ? null : placeIn(place);
    const at = left !== null && left.bar > 1 ? { stoppedAt: left.bar } : {};
    const broken = item.kind === "song" && hasBrokenRhythm(item);
    return item.kind === "song"
      ? {
          ...shared,
          ...at,
          artist: item.entry.artist ?? null,
          source: item.sheet === undefined ? FORMAT_NAMES[item.entry.format] : "Chord sheet",
          file: item.fileName,
          // One without a sound says so: that its rhythm could not be read is the same news.
          warning: broken || (item.sheet === undefined && !isSilent(item) && isDoubtful(item.report, item.entry.trackId)),
          ...(broken ? { broken: true } : {}),
          ...rowMarks(item),
          ...(isDemo(id) ? { demo: true } : {}),
          ...(isSilent(item) ? { silent: true } : {}),
          ...(item.sheet === undefined ? {} : { sheet: true, chords: chordsOf(item.sheet) }),
        }
      : { ...shared, ...at, kind: kindOf(item), artist: null, source: KIND_NAMES[kindOf(item)], warning: false, ...factsOf(item.recipe) };
  }
  const lensRow = (l: SavedLens): LibraryRow => ({ id: l.id, kind: "lens", title: l.name, artist: null, source: KIND_NAMES.lens, bestBpm: null, lastPlayed: null, warning: false, ...factsOf(l) });

  function deletedRow({ was, stats, at }: GoneItem): DeletedRow {
    const day = (ms: number) => localDay(ms, core.deps.clock.utcOffsetMinutes());
    return { row: was.kind === "lens" ? lensRow(was.lens) : itemRow(was, stats, null), on: day(at), until: day(at + KEPT_DELETED_MS) };
  }

  const rows = (): readonly LibraryRow[] => {
    const { savedLenses, items: stats } = core.profile();
    const places = core.places();
    return memo("rows", [items, savedLenses, stats, places], () => {
      const all: LibraryRow[] = items.map((item) => {
        const id = itemIdOf(item);
        return itemRow(item, Object.hasOwn(stats, id) ? stats[id] : undefined, Object.hasOwn(places, id) ? (places[id] ?? null) : null);
      });
      for (const l of savedLenses) all.push(lensRow(l));
      return all.sort((a, b) => byAge(b.id, a.id));
    });
  };
  const has = (id: string): boolean => items.some((x) => itemIdOf(x) === id);

  /** The lists as the page has them: by song, whatever version of it was put in. */
  const shownLists = (all: readonly LibraryRow[]): readonly SongList[] =>
    memo("lists", [all, lists], () => {
      const keys = new Map(all.map((r) => [r.id, songKey(r)]));
      return lists.map(({ id, name, songs }) => ({ id, name, songs: new Set(songs.flatMap((x) => keys.get(x) ?? [])) }));
    });

  const keptFront = core.kept("front");
  const lastFront = frontIn(keptFront.read());
  /** What the front page shows, noted for the next visit each time it changes. */
  const frontNow = (shelves: LibraryState["shelves"]): LibraryFront => {
    if (status !== "ready") return lastFront;
    return memo("front", [shelves], () => {
      const front = frontOf(shelves.songs.last, shelves.saved.last, shelves.saved.count);
      keptFront.write(JSON.stringify(front));
      return front;
    });
  };

  function build(): LibraryState {
    const all = rows();
    const lately = core.lately();
    const words = search.trim();
    // Each page is searched for itself: what one of them has does not keep a wrong letter from being forgiven on the other.
    const hits = memo("hits", [all, words], () => ({
      songs: find(all.filter((r) => r.kind === "song"), words, searched),
      saved: find(all.filter((r) => r.kind !== "song"), words, searched),
    }));
    const shelves = memo("shelves", [all, lately], () => {
      const songs = all.filter((r) => r.kind === "song");
      const saved = all.filter((r) => r.kind !== "song");
      const played = sorted(songs.filter((r) => r.demo !== true), "played", lately);
      return {
        songs: { count: songs.length, last: played.slice(0, LAST_SHOWN.songs), all: songs },
        saved: { count: saved.length, last: saved.slice(0, LAST_SHOWN.saved), all: saved },
      };
    });
    return {
      status,
      demo: { id: DEMO_ID, here: has(DEMO_ID), all: (core.deps.demo === undefined || has(DEMO_ID)) && shippedSheets.every((s) => has(s.id)), ...(shippedSheets[0] === undefined ? {} : { sheet: { id: shippedSheets[0].id, here: has(shippedSheets[0].id) } }) },
      rows: memo("found", [all, hits, kind, sort, turned, savedSort, lately], () => {
        const hit = new Set([...hits.songs.found, ...hits.saved.found]);
        const found = all.filter((r) => (kind === null || r.kind === kind) && hit.has(r));
        // The songs and what was saved are on pages of their own, each with an order of its own.
        const usual = sort === "added" && !turned && savedSort.sort === "added" && !savedSort.turned;
        return usual ? found : [...sorted(found.filter((r) => r.kind === "song"), sort, lately, turned), ...sorted(found.filter((r) => r.kind !== "song"), savedSort.sort, lately, savedSort.turned)];
      }),
      sort,
      turned,
      savedSort,
      lists: shownLists(all),
      list: showing,
      lately,
      total: all.length,
      shelves,
      front: frontNow(shelves),
      matches: memo("matches", [hits], () => ({ songs: { count: hits.songs.found.length, near: hits.songs.near }, saved: { count: hits.saved.found.length, near: hits.saved.near } })),
      closest: memo("closest", [all, hits, words], () => ({
        songs: words === "" || hits.songs.found.length > 0 ? [] : closestTo(words, all.filter((r) => r.kind === "song")),
        saved: words === "" || hits.saved.found.length > 0 ? [] : closestTo(words, all.filter((r) => r.kind !== "song")),
      })),
      removed: memo("removed", [lastGone, deleted], () => {
        const left = lastGone?.ids.filter((id) => deleted.some((g) => g.id === id)) ?? [];
        if (lastGone === null || left.length === 0) return null;
        return lastGone.ids.length === 1 ? lastGone.row : setRow(lastGone.id, left.length, lastGone.row.kind);
      }),
      deleted: memo("deleted", [deleted], () => deleted.map(deletedRow)),
      search,
      kind,
      message,
      importing: memo("importing", [incoming], () => pictureOf(incoming)),
    };
  }

  // -------------------------------------------------------------------------
  // The demo piece

  /** Whether the demo piece was put into the Library before: "in" once it was, "gone" when it was deleted. Kept on the device. */
  const keptDemo = core.kept("demo");
  /** The chord sheets that come with the app. */
  const shippedSheets = (core.deps.demoSheets ?? []).map(({ fileName, text }) => {
    const bytes = new TextEncoder().encode(text);
    return { id: `${DEMO_SHEETS}${fileName.replace(/\.\w+$/, "")}`, fileName, bytes, hash: hashBytes(bytes), ...demoSheetOf(text) };
  });
  type ShippedSheet = (typeof shippedSheets)[number];
  /** The ones that were put into the Library before, by id: one of them that is not there was deleted, and stays gone. */
  const keptSheets = core.kept("demo-sheet");
  const seenSheets = (): readonly string[] => {
    const text = keptSheets.read();
    if (text === "gone") return shippedSheets.map((s) => s.id);
    try {
      const v: unknown = JSON.parse(text ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };

  /** Puts the demo piece in; asked again while it is on its way, it is the same one. Its reader ends with it. */
  function addDemo(): Promise<Outcome> {
    demoComing ??= readDemo().finally(() => {
      demoComing = undefined;
      demoReader.dispose();
    });
    return demoComing;
  }

  /** Reads the demo file that ships with the app into the Library, as any song is added. */
  async function readDemo(): Promise<Outcome> {
    const file = core.deps.demo;
    if (file === undefined) return refuse("no-demo", "There is no demo piece in this copy of the app.");
    const bytes = new TextEncoder().encode(file.text);
    const read = await demoReader.read(bytes, file.fileName);
    if (!read.ok) return refuse(read.reason, "The demo piece could not be read.");
    const playable = read.report.tracks.filter((t) => !t.isPercussion);
    const trackId = playable.find((t) => t.id === read.report.defaultTrackId)?.id ?? playable[0]?.id;
    if (trackId === undefined) return refuse("no-tracks", "The demo piece has no track to play.");
    const prepared = await demoReader.prepare(bytes, file.fileName, trackId);
    if (!prepared.ok) return prepared;
    const item: SongItem = {
      kind: "song",
      entry: { id: DEMO_ID, title: read.title ?? "Amazing Grace", format: read.report.format, size: bytes.length, addedOn: core.today(), trackId },
      report: read.report,
      fileName: file.fileName,
      hash: hashBytes(bytes),
      sections: sectionsIn(prepared.piece.timeline.bars),
      bars: barCount(prepared.piece.timeline.bars),
    };
    await write(storage.putItem(item, bytes, { version: PREPARED_VERSION, trackId, piece: prepared.piece }));
    items = [...items.filter((x) => itemIdOf(x) !== DEMO_ID), item];
    deleted = deleted.filter((g) => g.id !== DEMO_ID);
    keptDemo.write("in");
    return OK;
  }

  /** Puts a chord sheet that comes with the app in. */
  async function addDemoSheet({ id, fileName, bytes, hash, sheet }: ShippedSheet): Promise<void> {
    const item: SongItem = {
      kind: "song",
      entry: { id, title: sheet.title, ...(sheet.artist === "" ? {} : { artist: sheet.artist }), format: SHEET_REPORT.format, size: bytes.length, addedOn: core.today(), trackId: null },
      report: SHEET_REPORT,
      fileName,
      hash,
      sheet,
    };
    await write(storage.putItem(item, bytes));
    items = [...items.filter((x) => itemIdOf(x) !== id), item];
    deleted = deleted.filter((g) => g.id !== id);
    keptSheets.write(JSON.stringify([...new Set([...seenSheets(), id])]));
  }

  /** The first visit after the app got a sheet puts it in. One that changed takes the place of the old one, unless the player tapped it; one that ships no more goes. */
  async function shipSheets(): Promise<void> {
    if (shippedSheets.length === 0) return;
    const seen = seenSheets();
    for (const shipped of shippedSheets) {
      const now = items.find((x) => itemIdOf(x) === shipped.id);
      const stale = now === undefined ? !seen.includes(shipped.id) : now.kind === "song" && now.hash !== shipped.hash && now.timing === undefined;
      if (stale) await addDemoSheet(shipped);
    }
    for (const id of items.map(itemIdOf)) {
      if (!id.startsWith(DEMO_SHEETS) || shippedSheets.some((s) => s.id === id)) continue;
      items = items.filter((x) => itemIdOf(x) !== id);
      await storage.deleteItem(id);
    }
  }

  // -------------------------------------------------------------------------
  // The hash of each file (UX-13c)

  /** Gives every song stored without a hash the hash of its stored file. One file is read at a time, and nothing waits for it but a question about duplicates. */
  async function fillHashes(): Promise<void> {
    const need = items.filter((x) => x.kind === "song" && x.hash === undefined).map(itemIdOf);
    const found = new Map<string, string>();
    for (const id of need) {
      if (!items.some((x) => itemIdOf(x) === id)) continue;
      const bytes = storedFileOf(await storage.loadFile(id).catch(() => undefined));
      if (bytes !== undefined) found.set(id, hashBytes(bytes));
    }
    // Written from what the items are now: one renamed or deleted in the meantime is not undone.
    for (const [id, hash] of found) {
      const now = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
      if (now === undefined || now.hash !== undefined) continue;
      const next: SongItem = { ...now, hash };
      items = items.map((x) => (x === now ? next : x));
      void write(storage.putItem(next));
    }
  }

  // -------------------------------------------------------------------------
  // The sections of each song, and how many bars it has

  /** Whether something is still to be read from the piece of a song: its sections, or, where its rhythm may be broken, how many bars it has. */
  const lacks = ({ sections, bars, report, entry }: SongItem): boolean => sections === undefined || (bars === undefined && mayBeBroken(report, entry.trackId));

  /**
   * Gives a song stored without them the sections its piece names and the count of its bars. Written from what the item is now, with nothing awaited in
   * between: what was done to it while the piece was read stays, and one that was deleted is not brought back.
   */
  function keepSections(id: string, piece: PreparedPiece): void {
    const now = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
    if (now === undefined || !lacks(now)) return;
    const next: SongItem = { ...now, sections: now.sections ?? sectionsIn(piece.timeline.bars), bars: barCount(piece.timeline.bars) };
    items = items.map((x) => (x === now ? next : x));
    // A row shows nothing new for a song with no names and a rhythm that holds.
    if (next.sections?.length !== 0 || hasBrokenRhythm(next)) view.refresh();
    void write(storage.putItem(next)).catch(() => undefined);
  }

  /** The same for every song, one at a time, from its prepared piece. One without a piece that can be read gets them when it is opened. */
  async function fillSections(): Promise<void> {
    const need = items.filter((x) => x.kind === "song" && lacks(x)).map(itemIdOf);
    for (const id of need) {
      const item = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
      if (item === undefined || !lacks(item) || item.entry.trackId === null) continue;
      const piece = storedPieceOf(await storage.loadPiece(id).catch(() => undefined), item.entry.trackId, true);
      // Only the names of its bars are asked, which a piece of the version before has too.
      if (piece !== undefined) keepSections(id, piece);
    }
  }

  /** The songs whose file has this many bytes. */
  const songsOfSize = (size: number): SongItem[] => items.filter((x): x is SongItem => x.kind === "song" && x.entry.size === size);

  // -------------------------------------------------------------------------
  // Taking items out and putting them back

  /** Takes one item out of the Library (a saved view out of the profile) and keeps it among the deleted ones; answers with that write, `null` when it is not there. */
  function takeAway(id: string): Promise<void> | null {
    const lens = lensById(id);
    const item = items.find((x) => itemIdOf(x) === id);
    const was: GoneItem["was"] | undefined = lens === undefined ? item : { kind: "lens", lens };
    if (was === undefined) return null;
    // A demo piece that was deleted stays gone, also at the next visit.
    if (id === DEMO_ID) keptDemo.write("gone");
    const stats = Object.hasOwn(core.profile().items, id) ? core.profile().items[id] : undefined;
    const gone: GoneItem = { kind: "gone", id, at: core.deps.clock.epochMs(), was, ...(stats === undefined ? {} : { stats }) };
    if (lens !== undefined) core.updateProfile((p) => ({ ...p, savedLenses: p.savedLenses.filter((l) => l.id !== id) }));
    else {
      items = items.filter((x) => itemIdOf(x) !== id);
      deps.onItemChanged(id, null);
    }
    if (stats !== undefined) core.updateProfile((p) => ({ ...p, items: Object.fromEntries(Object.entries(p.items).filter(([x]) => x !== id)) }));
    deleted = [gone, ...deleted.filter((g) => g.id !== id)];
    return storage.putItem(gone);
  }

  /** Puts one deleted item back where it was; answers with the write of it. */
  function putBack({ id, was, stats }: GoneItem): Promise<void> {
    if (id === DEMO_ID) keptDemo.write("in");
    if (was.kind === "lens") {
      const { lens } = was;
      core.updateProfile((p) => {
        const others = p.savedLenses.filter((l) => l.id !== id);
        const at = others.findIndex((l) => byAge(l.id, id) > 0);
        return { ...p, savedLenses: at < 0 ? [...others, lens] : [...others.slice(0, at), lens, ...others.slice(at)] };
      });
      return storage.deleteItem(id);
    }
    items = [...items, was];
    if (stats !== undefined) core.updateStats(id, () => stats);
    return storage.putItem(was);
  }

  /** Puts back those of `ids` that are still among the deleted ones. */
  async function putBackAll(ids: readonly string[]): Promise<Outcome> {
    const back = deleted.filter((g) => ids.includes(g.id));
    if (back.length === 0) return refused(refuse("not-found", "That was already put back, or is gone for good."));
    const lenses = back.filter((g) => g.was.kind === "lens").length;
    if (lenses > 0 && core.profile().savedLenses.length + lenses > PROFILE_LIMITS.savedLenses) return refused(refuse("library-full", LENSES_FULL));
    deleted = deleted.filter((g) => !back.includes(g));
    const writes = back.map(putBack);
    done();
    await write(Promise.all(writes).then(() => undefined));
    return OK;
  }

  /** The row that stands for several items deleted together. */
  const setRow = (id: string, count: number, kind: ItemKind): LibraryRow => ({ id, kind, title: `${String(count)} item${count === 1 ? "" : "s"}`, artist: null, source: "", bestBpm: null, lastPlayed: null, warning: false, count });

  // -------------------------------------------------------------------------
  // Saved copies

  async function gather(): Promise<{ items: CopiedItem[]; goneDemos: string[] }> {
    await writes;
    const all: CopiedItem[] = [];
    for (const item of items) {
      const file = item.kind === "song" ? storedFileOf(await storage.loadFile(item.entry.id).catch(() => undefined)) : undefined;
      // One added before the audio was left out still has it.
      all.push(file === undefined ? { item } : { item, file: withoutAudio(file) });
    }
    const seen = [...(keptDemo.read() === null ? [] : [DEMO_ID]), ...seenSheets()];
    return { items: all, goneDemos: seen.filter((id) => !has(id)) };
  }

  /** The song of the copy, with the bookmarks and the timing of the one it stands for where it has none of its own there. */
  function withMarksOf(mine: SongItem, song: SongItem): SongItem {
    const marks = song.bookmarks ?? [];
    const more = (mine.bookmarks ?? []).filter((b) => !marks.some((m) => m.id === b.id || (m.bar === b.bar && m.name === b.name)));
    const timing = song.timing ?? mine.timing;
    return { ...song, ...(more.length === 0 ? {} : { bookmarks: [...marks, ...more].slice(0, BOOKMARKS_MAX) }), ...(timing === undefined ? {} : { timing }) };
  }

  async function takeIn(copied: readonly CopiedItem[], goneDemos: readonly string[]): ReturnType<Library["takeIn"]> {
    // Both write to the items here.
    await Promise.all([filling, writes]);
    const next = copied.map(({ item: was, file }): CopiedItem => {
      const item = wellNamed(was);
      // The hash is of the file as it came, which the one in the copy need not be any more.
      return item.kind === "song" && file !== undefined ? { item: { ...item, hash: item.hash ?? hashBytes(file) }, file: withoutAudio(file) } : { item };
    });
    const coming = new Set(next.map((x) => itemIdOf(x.item)));
    /** What is here under another id, and the id that stands for it from now on. */
    const replaced = new Map<string, string>();
    const leaving = new Set<string>();
    for (const mine of items) {
      const id = itemIdOf(mine);
      if (coming.has(id)) continue;
      const marked = mine.kind === "song" && ((mine.bookmarks?.length ?? 0) > 0 || mine.timing !== undefined);
      if (goneDemos.includes(id) && isDemo(id) && !marked) {
        leaving.add(id);
        continue;
      }
      const same = mine.kind === "song" ? (x: StoredItem) => x.kind === "song" && mine.hash !== undefined && x.hash === mine.hash : sameAs(mine);
      const twin = next.find((x) => same(x.item) && (mine.kind === "song" ? x.file !== undefined : titleOf(x.item) === mine.title));
      if (twin === undefined) continue;
      if (mine.kind === "song" && twin.item.kind === "song") twin.item = withMarksOf(mine, twin.item);
      leaving.add(id);
      replaced.set(id, itemIdOf(twin.item));
    }

    /** What puts the storage back as it was. */
    const undo: (() => Promise<void>)[] = [];
    for (const { item, file } of next) {
      const id = itemIdOf(item);
      // One that was deleted here still has its file.
      const mine = items.find((x) => itemIdOf(x) === id) ?? deleted.find((g) => g.id === id);
      const old = mine?.kind === "song" || mine?.kind === "gone" ? storedFileOf(await storage.loadFile(id).catch(() => undefined)) : undefined;
      if (mine === undefined) undo.push(() => storage.deleteItem(id));
      else undo.push(() => storage.putItem(mine, old));
      const stays = file === undefined || (old !== undefined && hashBytes(old) === hashBytes(file));
      // Another file has another piece made from it: the old one goes with the old file.
      if (mine !== undefined && !stays) await write(storage.deleteItem(id));
      await write(storage.putItem(item, stays ? undefined : file));
      if (storage.noRoom?.() === true) {
        for (const back of undo.reverse()) await write(back());
        return refuse("no-room", "There is not enough room on this device for the songs in this file, so nothing was changed.");
      }
    }
    for (const id of leaving) await write(storage.deleteItem(id));

    const known = new Set(items.map(itemIdOf));
    items = [...items.filter((x) => !coming.has(itemIdOf(x)) && !leaving.has(itemIdOf(x))), ...next.map((x) => x.item)];
    if (coming.has(DEMO_ID)) keptDemo.write("in");
    else if (leaving.has(DEMO_ID)) keptDemo.write("gone");
    keptSheets.write(JSON.stringify([...new Set([...seenSheets(), ...[...coming].filter((id) => id.startsWith(DEMO_SHEETS))])]));
    // What was deleted before may be back now: there is nothing left to undo.
    deleted = deleted.filter((g) => !coming.has(g.id));
    lastGone = null;
    core.dismissToast();
    for (const id of leaving) deps.onItemChanged(id, null);
    for (const { item } of next) if (known.has(itemIdOf(item))) deps.onItemChanged(itemIdOf(item), calledOf(item));
    view.refresh();
    return { ok: true, replaced };
  }

  // -------------------------------------------------------------------------
  // The player's lists

  function keepLists(next: readonly KeptList[]): void {
    lists = next;
    if (!lists.some((l) => l.id === showing)) show(null);
    keptLists.write(JSON.stringify(lists));
    core.deps.tabs?.tell();
    view.refresh();
  }

  function show(id: string | null): void {
    if (showing === id) return;
    showing = id;
    keptList.write(id ?? "");
  }

  /** Every version of the songs of these items. */
  function versionsOf(ids: readonly string[]): readonly LibraryRow[] {
    const all = rows();
    const asked = new Set(ids);
    const songs = new Set(all.filter((r) => asked.has(r.id)).map(songKey));
    return all.filter((r) => r.kind === "song" && songs.has(songKey(r)));
  }

  /** The name as it is kept, or why it cannot be the one of a list. `id` is the list that is renamed. */
  function nameForList(typedName: string, id?: string): string | Refused {
    const name = listName(typedName);
    if (name === "") return refuse("no-name", "Give the list a name.");
    const other = calledList(lists.filter((l) => l.id !== id), name);
    return other === undefined ? name : refuse("name-taken", `You already have a list called ${other.name}.`);
  }

  function putWords(versions: readonly LibraryRow[], into: boolean, name: string): string {
    const n = new Set(versions.map(songKey)).size;
    return `${into ? "Put" : "Took"} ${String(n)} song${n === 1 ? "" : "s"} ${into ? "in" : "out of"} ${name}`;
  }

  /** Puts the lists back as they were before a change that a note told of. */
  const listsBack = (before: readonly KeptList[], shown: string | null) => (): Promise<Outcome> => {
    showing = null;
    keepLists(before);
    show(shown);
    view.refresh();
    return Promise.resolve(OK);
  };

  // -------------------------------------------------------------------------
  // Commands

  function refused(outcome: Refused): Refused {
    message = outcome.message;
    view.refresh();
    return outcome;
  }

  function done(): { ok: true } {
    message = null;
    view.refresh();
    return OK;
  }

  /** Undoes an add (UX-12b): the item goes for good, with nothing to put back, and the player goes back to the screen they added it from. */
  async function takeOut(id: string, from: Screen): Promise<Outcome> {
    if (!items.some((x) => itemIdOf(x) === id)) return refused(GONE);
    items = items.filter((x) => itemIdOf(x) !== id);
    deps.onItemChanged(id, null);
    if (Object.hasOwn(core.profile().items, id)) {
      core.updateProfile((p) => ({ ...p, items: Object.fromEntries(Object.entries(p.items).filter(([x]) => x !== id)) }));
    }
    if (core.screen() !== from) core.deps.navigate(from);
    done();
    await write(storage.deleteItem(id));
    return OK;
  }

  // -------------------------------------------------------------------------
  // The moves of an import
  //
  // A move that is not legal from the state the import is in is refused: it changes nothing, and answers no state.
  // The new state is in place before anybody is told of it, so that what a listener asks for in turn finds it, and the
  // task that made the move holds the state it moved to: after an `await` it goes on only while that is still the one.

  function moveTo<S extends Import>(next: S): S {
    incoming = next;
    view.refresh();
    return next;
  }

  /** A newer file or a cancel takes the importer. A file that is being written is told which, once: it is not the import any more. */
  function takeOver<S extends Import>(why: "canceled" | "replaced", next: S): S {
    if (incoming.at === "storing") incoming.left = why;
    return moveTo(next);
  }

  const startReading = (fileName: string): In<"reading"> => takeOver("replaced", { at: "reading", fileName });
  const clear = (): void => void takeOver("canceled", IDLE);

  function readingDone(from: In<"reading">, file: ReadFile): In<"ready"> | undefined {
    return incoming === from ? moveTo({ at: "ready", ...file }) : undefined;
  }

  /** The read of the file came to nothing; answers what is said to whoever asked for it. */
  function readingFailed(from: In<"reading">, failure: ImportFailure | null, words?: string): Refused {
    if (incoming !== from) return REPLACED;
    moveTo({ at: "failed", fileName: from.fileName, failure, words: words ?? null });
    return refuse(failure ?? "unreadable", words ?? importVM({ status: "failed", failure, report: null, selectedTrackId: null }).message ?? "");
  }

  function choose(trackId: string): In<"ready"> | undefined {
    if (incoming.at !== "ready" || !trackRows(incoming.report, null).some((t) => t.id === trackId && t.choosable)) return undefined;
    return moveTo({ ...incoming, trackId, trackTouched: true });
  }

  function startPreparing(): In<"preparing"> | undefined {
    return incoming.at === "ready" ? moveTo({ ...incoming, at: "preparing" }) : undefined;
  }

  /** The track could not be prepared: the file is still there, for another try. */
  function preparingFailed(from: In<"preparing">): void {
    if (incoming === from) moveTo({ ...from, at: "ready" });
  }

  function startStoring(from: In<"preparing">): In<"storing"> | undefined {
    return incoming === from ? moveTo({ ...from, at: "storing" }) : undefined;
  }

  /** The file is in the Library: the importer is free, unless it has gone on to something else. */
  function storingDone(from: In<"storing">): void {
    if (incoming === from) moveTo(IDLE);
  }

  const lensById = (id: string) => core.profile().savedLenses.find((l) => l.id === id);

  const commands: LibraryCommands = {
    setSearch(text) {
      search = text;
      view.refresh();
    },
    setSort(next, around = false) {
      sort = next;
      turned = around;
      keptSort.write(around ? `${next} turned` : next);
      view.refresh();
    },
    setSavedSort(next, around = false) {
      savedSort = { sort: next, turned: around };
      keptSavedSort.write(around ? `${next} turned` : next);
      view.refresh();
    },
    showList(id) {
      show(lists.find((l) => l.id === id)?.id ?? null);
      view.refresh();
    },
    addList(typedName, ids = [], note = false) {
      const name = nameForList(typedName);
      if (typeof name !== "string") return name;
      const id = core.deps.newId();
      const versions = versionsOf(ids);
      const back = listsBack(lists, showing);
      keepLists([...lists, { id, name, songs: versions.map((r) => r.id) }]);
      if (note) core.showToast(putWords(versions, true, name), back);
      return { ok: true, id };
    },
    fillList(typedName, ids) {
      const there = calledList(lists, listName(typedName));
      return there === undefined ? commands.addList(typedName, ids) : { ...commands.putInList(there.id, ids, true), id: there.id };
    },
    renameList(id, typedName) {
      if (!lists.some((l) => l.id === id)) return GONE;
      const name = nameForList(typedName, id);
      if (typeof name !== "string") return name;
      keepLists(lists.map((l) => (l.id === id ? { ...l, name } : l)));
      return OK;
    },
    deleteList(id) {
      const gone = lists.find((l) => l.id === id);
      if (gone === undefined) return GONE;
      const back = listsBack(lists, showing);
      keepLists(lists.filter((l) => l !== gone));
      core.showToast(`Deleted the list ${gone.name}. Its songs are still here.`, back);
      return OK;
    },
    putInList(id, ids, into, note = false) {
      const list = lists.find((l) => l.id === id);
      if (list === undefined) return GONE;
      const versions = versionsOf(ids);
      const back = listsBack(lists, showing);
      const its = new Set(versions.map((r) => r.id));
      const without = list.songs.filter((x) => !its.has(x));
      keepLists(lists.map((l) => (l === list ? { ...l, songs: into ? [...without, ...its] : without } : l)));
      if (note) core.showToast(putWords(versions, into, list.name), back);
      return OK;
    },
    setKind(next) {
      kind = next;
      view.refresh();
    },
    async openItem(id) {
      // The front page names songs before they are read: a press that is early waits for them.
      if (status === "loading") await reading;
      if (lensById(id) !== undefined) {
        const r = deps.explorer.commands.openSavedLens(id);
        if (r.ok) core.deps.navigate("practice");
        return r;
      }
      const item = items.find((x) => itemIdOf(x) === id);
      if (item === undefined) return refused(GONE);
      message = null;
      view.refresh();
      if (item.kind === "song" && item.sheet !== undefined) {
        const r = deps.openSheet(id);
        if (r.ok) core.deps.navigate("practice");
        return r;
      }
      if (item.kind === "progression" && item.recipe.kind === "progression" && hasPage(item.recipe)) {
        const r = deps.openProgression(item, item.recipe);
        if (r.ok) core.deps.navigate("practice");
        return r;
      }
      if (item.kind !== "song" && item.recipe.kind === "licks") {
        const r = deps.openLicks(item.recipe);
        if (r.ok) core.deps.navigate("practice", "licks");
        return r;
      }
      const onPage = item.kind === "song" ? null : deps.openExercise(item);
      if (onPage === null) return deps.openInPlayer(id);
      if (onPage.ok) core.deps.navigate("practice");
      return onPage;
    },
    deleteItem: (id) => commands.deleteItems([id]),
    async deleteItems(ids) {
      const byId = new Map(rows().map((r) => [r.id, r]));
      const going = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
      const [first] = going;
      if (first === undefined) return refused(ids.length === 1 ? GONE : refuse("nothing-to-delete", "There is nothing to delete."));
      // The first of them stays first among the deleted ones.
      const writes = [...going].reverse().flatMap((r) => takeAway(r.id) ?? []);
      const gone = going.map((r) => r.id);
      // One item deleted this way is deleted as it is alone.
      const id = going.length === 1 ? first.id : `set-${core.deps.newId()}`;
      lastGone = { id, row: first, ids: gone };
      done();
      if (going.length > 1) core.showToast(`Deleted ${String(going.length)} items`, () => putBackAll(gone));
      await write(Promise.all(writes).then(() => undefined));
      return { ok: true, id };
    },
    restoreItem: (id) => putBackAll(lastGone?.id === id ? lastGone.ids : [id]),
    async forgetDeleted(ids) {
      const going = deleted.filter((g) => ids.includes(g.id));
      deleted = deleted.filter((g) => !going.includes(g));
      done();
      await write(Promise.all(going.map((g) => storage.deleteItem(g.id))).then(() => undefined));
      return OK;
    },
    async bringBackDemo() {
      if (status === "loading") await reading;
      // One that waits among the deleted ones comes back as it was, with its bookmarks.
      const waiting = deleted.flatMap((g) => (isDemo(g.id) ? [g.id] : []));
      if (waiting.length > 0) await putBackAll(waiting);
      if (!has(DEMO_ID)) {
        const added = await addDemo();
        if (!added.ok) return refused(added);
      }
      for (const s of shippedSheets) if (!has(s.id)) await addDemoSheet(s);
      return done();
    },
    renameItem: (id, title, artist) => commands.renameItems([id], title, artist),
    async renameItems(ids, title, artist) {
      const name = clipText(title, NAME_MAX_CHARS).trim();
      if (name === "") return refused(refuse("no-name", "Give it a name."));
      const [id = ""] = ids;
      if (lensById(id) !== undefined) {
        core.updateProfile((p) => ({ ...p, savedLenses: p.savedLenses.map((l) => (l.id === id ? { ...l, name: typed(name, PROFILE_LIMITS.nameChars) } : l)) }));
        return done();
      }
      const renamed = new Map<StoredItem, StoredItem>();
      for (const item of items) {
        if (!ids.includes(itemIdOf(item))) continue;
        const by = artist === undefined ? calledOf(item).artist : clipText(artist, NAME_MAX_CHARS).trim() || null;
        renamed.set(item, item.kind === "song" ? { ...calledSong(item, { title: name, artist: by }), named: true } : { ...item, title: name, named: true });
      }
      if (renamed.size === 0) return refused(GONE);
      items = items.map((x) => renamed.get(x) ?? x);
      const next = [...renamed.values()];
      for (const item of next) deps.onItemChanged(itemIdOf(item), calledOf(item));
      done();
      await write(Promise.all(next.map((item) => storage.putItem(item))).then(() => undefined));
      return OK;
    },
    async exportItem(id) {
      const { saveFile } = core.deps;
      const lens = lensById(id);
      const item = items.find((x) => itemIdOf(x) === id);
      if (item?.kind === "song") {
        const bytes = storedFileOf(await storage.loadFile(id));
        if (bytes === undefined) return refused(refuse("file-missing", "The file of this song is missing. Import it again."));
        saveFile(songFileName(item.fileName), "application/octet-stream", bytes);
        return done();
      }
      const content =
        lens !== undefined
          ? { kind: "lens", title: lens.name, lens: lens.lens }
          : item !== undefined
            ? { title: item.title, ...item.recipe }
            : undefined;
      if (content === undefined) return refused(GONE);
      saveFile(fileNameOf(content.title, ".json"), "application/json", JSON.stringify({ app: "guitar-tutor", version: 1, ...content }, null, 2));
      return done();
    },
    async importFile(file, folder) {
      // What is still read for the file this one replaces is stopped, not waited for.
      importReader.cancel();
      message = null;
      const fileName = clipText(file.name, NAME_MAX_CHARS);
      const reading = startReading(fileName);
      if (file.size > (MAY_HAVE_AUDIO.test(file.name) ? MAX_WITH_AUDIO : MAX_FILE_BYTES)) return readingFailed(reading, "file-too-large");
      let whole: Uint8Array<ArrayBuffer>;
      try {
        whole = new Uint8Array(await file.arrayBuffer());
      } catch {
        return readingFailed(reading, null);
      }
      const bytes = withoutAudio(whole);
      if (bytes.length > MAX_FILE_BYTES) return readingFailed(reading, "file-too-large");
      const came = { size: whole.length, hash: hashBytes(whole) };
      if (incoming !== reading) return REPLACED;
      const r = await importReader.read(bytes, file.name);
      if (incoming !== reading) return REPLACED;
      if (!r.ok) return readingFailed(reading, r.reason === "cancelled" ? null : r.reason, r.words);
      const { sheet } = r;
      const trackId = playedTrackOf(r.report);
      if (trackId === null && sheet === undefined) return readingFailed(reading, "no-tracks");
      // Most of the notes of such a file would be lost without a word. Few files have a bar that is far too full, so few are prepared twice.
      if (trackId !== null && mayBeBroken(r.report, trackId)) {
        const prepared = await importReader.prepare(bytes, file.name, trackId);
        if (incoming !== reading) return REPLACED;
        if (prepared.ok && isBroken(r.report, trackId, barCount(prepared.piece.timeline.bars))) return readingFailed(reading, "corrupt-file", BROKEN_RHYTHM);
      }
      const names = namesOf(fileName, folder === undefined ? r : { title: folder.title ?? r.title, artist: folder.artist });
      const ready = readingDone(reading, { fileName, report: r.report, bytes, came, trackId, trackTouched: false, ...names, ...(folder === undefined ? {} : { named: true as const }), ...(sheet === undefined ? {} : { sheet }) });
      return ready === undefined ? REPLACED : OK;
    },
    chooseTrack(trackId) {
      choose(trackId);
    },
    noteAdded(ids) {
      const found = items.filter((x) => ids.includes(itemIdOf(x)));
      const added = found.map(itemIdOf);
      const [only] = found;
      if (only === undefined) return;
      const from = core.screen();
      const text = found.length === 1 ? `Added ${titleOf(only)} to your songs` : `Added ${String(found.length)} files to your songs`;
      core.showToast(text, async () => {
        for (const id of added) await takeOut(id, from);
        return OK;
      });
    },
    async acceptImport(how) {
      const preparing = startPreparing();
      if (preparing === undefined) return refused(refuse("nothing-to-add", "Choose a file first."));
      const { report, bytes, came, trackId, fileName, title, artist, named, trackTouched, sheet } = preparing;
      const r = trackId === null ? null : await importReader.prepare(bytes, fileName, trackId);
      if (incoming !== preparing) return REPLACED;
      if (r !== null && !r.ok) {
        preparingFailed(preparing);
        return refused(r);
      }
      const id = core.deps.newId();
      // One of several, with more than one track to play and none chosen: its list opens the first time it is played (UX-13a).
      const pending = how === "quiet" && !trackTouched && playableCount(report) > 1;
      const item: SongItem = {
        kind: "song",
        entry: { id, title, ...(artist === null ? {} : { artist }), format: report.format, size: came.size, addedOn: core.today(), trackId },
        report,
        fileName,
        hash: came.hash,
        ...(named === undefined ? {} : { named }),
        ...(r === null ? {} : { sections: sectionsIn(r.piece.timeline.bars), bars: barCount(r.piece.timeline.bars) }),
        ...(sheet === undefined ? {} : { sheet }),
        ...(pending ? { trackPending: true as const } : {}),
      };
      const storing = startStoring(preparing);
      if (storing === undefined) return REPLACED;
      await write(storage.putItem(item, bytes, r === null || trackId === null ? undefined : { version: PREPARED_VERSION, trackId, piece: r.piece }));
      // Canceled while it was written: it was never in the list, and the storage lets go of it again.
      if (storing.left === "canceled") {
        await write(storage.deleteItem(id));
        return REPLACED;
      }
      items = [...items, item];
      // It is in no list yet, and is not to be hidden behind one.
      show(null);
      storingDone(storing);
      const from = core.screen();
      if (how !== "quiet") core.showToast(`Added ${title} to your songs`, () => takeOut(id, from));
      done();
      // Opened after the note: the note's Undo goes back to where the player was, not to the piece.
      if (how === "open" && storing.left !== "replaced") {
        const opened = await commands.openItem(id);
        if (!opened.ok) return { ...opened, id };
      }
      return { ok: true, id };
    },
    cancelImport() {
      importReader.cancel();
      clear();
    },
    async findSame(file) {
      await hashing;
      // A file is read only when something in the Library has its size.
      if (songsOfSize(file.size).length === 0) return null;
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        return null;
      }
      const hash = hashBytes(bytes);
      const same = songsOfSize(bytes.length).find((x) => x.hash === hash);
      return same === undefined ? null : { id: same.entry.id, title: same.entry.title };
    },
    async fingerprints() {
      await hashing;
      return new Set(items.flatMap((x) => (x.kind === "song" && x.hash !== undefined ? [x.hash] : [])));
    },
    itemsWith(hashes) {
      const asked = new Set(hashes);
      return items.flatMap((x) => (x.kind === "song" && x.hash !== undefined && asked.has(x.hash) ? [x.entry.id] : []));
    },
    hasRoom: () => storage.noRoom?.() !== true,
    noteFolderAdded(ids, unread) {
      const wanted = new Set(ids);
      const added = items.filter((x) => wanted.has(itemIdOf(x))).map(itemIdOf);
      if (added.length === 0) return;
      const from = core.screen();
      const files = `${String(added.length)} file${added.length === 1 ? "" : "s"}`;
      core.showToast(`Added ${files} to your songs.${unread > 0 ? ` ${String(unread)} could not be read.` : ""}`, async () => {
        for (const id of added) await takeOut(id, from);
        return OK;
      });
    },
  };

  const view = createView(build, commands);
  core.onChange(() => view.refresh());

  /** Everything the storage has, and on a first visit what ships with the app. */
  async function readAll(): Promise<void> {
    const all = await storage.loadItems();
    const stored = all.flatMap((v) => storedItemOf(v) ?? []).map((was) => {
      const item = wellNamed(was);
      if (item !== was) void write(storage.putItem(item)).catch(() => undefined);
      return item;
    });
    const gone = all.flatMap((v) => goneItemOf(v) ?? []);
    const waiting = (g: GoneItem): boolean => core.deps.clock.epochMs() - g.at < KEPT_DELETED_MS;
    deleted = [...deleted, ...gone.filter(waiting).sort((a, b) => b.at - a.at || byAge(b.id, a.id))];
    for (const g of gone) if (!waiting(g)) void write(storage.deleteItem(g.id)).catch(() => undefined);
    // Anything added while the storage was opening stays.
    const early = new Set(items.map(itemIdOf));
    items = [...stored.filter((x) => !early.has(itemIdOf(x))), ...items];
    // The first visit puts the demo piece in; after it was in once, it comes back only from Settings.
    if (core.deps.demo !== undefined && keptDemo.read() === null) {
      if (items.some((x) => itemIdOf(x) === DEMO_ID)) keptDemo.write("in");
      else await addDemo().catch(() => undefined);
    } else if (core.deps.demo !== undefined && keptDemo.read() === "in") {
      // A device that has another demo piece, the one before or this one as it was, gets this one in its place; not where the player marked bars in it.
      const shipped = hashBytes(new TextEncoder().encode(core.deps.demo.text));
      const marked = (x: StoredItem | undefined): boolean => x?.kind === "song" && (x.bookmarks?.length ?? 0) > 0;
      const old = items.find((x) => itemIdOf(x) === OLD_DEMO_ID);
      const now = items.find((x) => itemIdOf(x) === DEMO_ID);
      const stale = now === undefined ? old !== undefined : now.kind === "song" && now.hash !== shipped && !marked(now);
      if (stale && (await addDemo().catch(() => undefined))?.ok === true && old !== undefined && !marked(old)) {
        items = items.filter((x) => x !== old);
        await storage.deleteItem(OLD_DEMO_ID).catch(() => undefined);
      }
    }
    await shipSheets().catch(() => undefined);
    status = "ready";
    view.refresh();
    // After the list is shown, and not waited for: only a question about duplicates waits for it.
    hashing = fillHashes().catch(() => undefined);
    filling = hashing.then(fillSections).catch(() => undefined);
  }

  return {
    ...view,
    load() {
      const read = readAll();
      reading = read.catch(() => undefined);
      return read;
    },
    gather,
    takeIn,
    rereadLists() {
      const text = keptLists.read();
      if (text === null || text === JSON.stringify(lists)) return;
      lists = listsIn(text);
      if (!lists.some((l) => l.id === showing)) show(null);
      view.refresh();
    },
    takeLists: (note, replaced) => keepLists(joinedLists(listsIn(note), lists, replaced)),
    open,
    sheet(id) {
      const item = items.find((x) => itemIdOf(x) === id);
      if (item === undefined) return status === "loading" ? undefined : null;
      return item.kind === "song" && item.sheet !== undefined ? { id, title: item.entry.title, artist: item.entry.artist ?? null, sheet: item.sheet, timing: item.timing ?? null, opening: shippedSheets.find((s) => s.id === id)?.opening ?? null } : null;
    },
    sheets: () =>
      memo("sheets", [items], () =>
        items
          .flatMap((x) => (x.kind === "song" && x.sheet !== undefined ? [{ id: x.entry.id, title: x.entry.title, artist: x.entry.artist ?? null }] : []))
          .sort((a, b) => a.title.localeCompare(b.title, "en")),
      ),
    setTiming(id, timing) {
      const item = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
      if (item === undefined) return;
      const next: SongItem = { ...item };
      if (timing === null) delete next.timing;
      else next.timing = timing;
      items = items.map((x) => (x === item ? next : x));
      view.refresh();
      void write(storage.putItem(next));
    },
    bookmarks(id) {
      const item = items.find((x) => itemIdOf(x) === id);
      return item?.kind === "song" ? (item.bookmarks ?? NO_MARKS) : null;
    },
    setBookmarks(id, change) {
      const item = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === id);
      if (item === undefined) return false;
      // In place at once, so that a second save starts from this one.
      const next: SongItem = { ...item, bookmarks: change(item.bookmarks ?? NO_MARKS) };
      items = items.map((x) => (x === item ? next : x));
      view.refresh();
      void write(storage.putItem(next));
      return true;
    },
    add(item, named = false) {
      const same = sameAs(item);
      const there = items.find((x): x is MadeItem => same(x) && (!named || titleOf(x) === item.title));
      if (there !== undefined) return there.title;
      items = [...items, item];
      view.refresh();
      void write(storage.putItem(item));
      return null;
    },
    savedAs: (item) => items.find((x): x is MadeItem => sameAs(item)(x))?.id,
    made: (id) => items.find((x): x is MadeItem => x.kind !== "song" && x.id === id),
    isAs: (item, now) => sameAs(now)(item),
    update(item) {
      if (!items.some((x) => x.kind !== "song" && x.id === item.id)) return;
      items = items.map((x) => (x.kind !== "song" && x.id === item.id ? item : x));
      view.refresh();
      void write(storage.putItem(item));
    },
    progressions: () =>
      memo("progressions", [items], () =>
        items
          .flatMap((x) => (x.kind === "progression" && x.recipe.kind === "progression" && hasPage(x.recipe) ? [{ id: x.id, title: x.title }] : []))
          .sort((a, b) => a.title.localeCompare(b.title, "en")),
      ),
    titles: () => memo("titles", [items], () => new Map(items.map((x) => [itemIdOf(x), titleOf(x)]))),
    settled: async () => void (await writes),
    dispose() {
      for (const reader of [importReader, songReader, demoReader]) reader.dispose();
    },
  };
}
