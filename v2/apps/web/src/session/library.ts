/** The library: imported songs, saved exercises, progressions and lenses, and the import and progression builder that fill it. */

import type { ImportFailure, ImportReport, ImportVM, ItemStats, SavedLens, ScoreFormat } from "@gt/contracts";
import { PROFILE_LIMITS } from "@gt/persistence";
import { importVM } from "@gt/viewmodels";
import { OK, refuse, type Core } from "./core";
import type { Explorer } from "./explore";
import { MAX_FILE_BYTES, NAME_MAX_CHARS, clipText, type PreparedPiece } from "./host/protocol";
import { PDF_FAILURE, PDF_NOTE_PREFIX, isPdf, pdfReport } from "../import/pdf";
import { drillPiece } from "./drill";
import { exercisePiece, progressionPiece } from "./make";
import { placeIn, type Loaded, type OpenResult } from "./play";
import { createProgression } from "./progression";
import { createMemo, createView, type View } from "./store";
import { pickTrack, playableCount, trackRows } from "./trackChoice";
import { PREPARED_VERSION, itemIdOf, type MadeItem, type SongItem, type StoredItem } from "./storage/types";
import { storedFileOf, storedItemOf, storedPieceOf } from "./storage/validate";
import { LENSES_FULL, typed } from "./typed";
import type { ItemKind, LibraryCommands, LibraryRow, LibraryState, Outcome, Screen } from "./types";

const FORMAT_NAMES: Record<ScoreFormat, string> = {
  gp3: "Guitar Pro 3",
  gp4: "Guitar Pro 4",
  gp5: "Guitar Pro 5",
  gpx: "Guitar Pro 6",
  gp: "Guitar Pro",
  musicxml: "MusicXML",
  alphatex: "alphaTex",
  pdf: "PDF",
};
const KIND_NAMES: Record<Exclude<ItemKind, "song">, string> = { exercise: "Exercise", progression: "Progression", lens: "Saved view" };

type Refused = Extract<Outcome, { ok: false }>;
/** The id of the demo piece. It sorts as the oldest item, so that the player's own files come first. */
export const DEMO_ID = "0-demo-minor-blues-in-b";

const GONE = refuse("not-found", "That is no longer in the Library.");
const REPLACED = refuse("replaced", "Another file was opened instead.");

export interface LibraryDeps {
  explorer: Explorer;
  /** Loads a piece into the player and shows it. */
  play(loaded: Loaded): void;
  /** Opens an item in the player by id. */
  openInPlayer(id: string): Promise<Outcome>;
  /** An item was renamed (`title`) or removed (`null`). */
  onItemChanged(id: string, title: string | null): void;
}

export interface Library extends View<LibraryState, LibraryCommands> {
  load(): Promise<void>;
  /** Reads an item for the player. */
  open(id: string, trackId?: string): Promise<OpenResult>;
  add(item: MadeItem): void;
  /** Titles of everything that can be played, by id. */
  titles(): ReadonlyMap<string, string>;
  /** Resolves when every write so far is done. */
  settled(): Promise<void>;
}

/** The file being imported. */
interface Incoming {
  fileName: string | null;
  status: "idle" | "reading" | "done" | "failed";
  failure: ImportFailure | null;
  /** What to say of the failure when the reader of the file has words of its own (a PDF). */
  words: string | null;
  report: ImportReport | null;
  title: string;
  artist: string | null;
  bytes: Uint8Array<ArrayBuffer> | null;
  trackId: string | null;
  /** The player chose a track, or was shown the list: it is not only the pick (UX-13a). */
  trackTouched: boolean;
  saving: boolean;
}

const IDLE: Incoming = { fileName: null, status: "idle", failure: null, words: null, report: null, title: "", artist: null, bytes: null, trackId: null, trackTouched: false, saving: false };

/** A deleted item with what it takes to put it back. */
type Removed = { row: LibraryRow } & (
  | { lens: SavedLens }
  | {
      item: StoredItem;
      stats: ItemStats | undefined;
      /** The file of a song, once the storage has let go of the item. */
      emptied: Promise<Uint8Array<ArrayBuffer> | undefined>;
    }
);
/** How many deleted items are kept: a song keeps its whole file in memory. */
const REMOVED_MAX = 10;

/** The two-letter pieces of a text, with how often each comes: what two names share is how alike they are. */
function pairs(text: string): Map<string, number> {
  const letters = [...text.toLowerCase().replace(/\s+/g, " ").trim()];
  const found = new Map<string, number>();
  for (let i = 0; i + 1 < letters.length; i++) {
    const pair = `${letters[i] ?? ""}${letters[i + 1] ?? ""}`;
    found.set(pair, (found.get(pair) ?? 0) + 1);
  }
  return found;
}

/** 0 to 1: how much of two names is the same (the Dice coefficient of their letter pairs). */
function likeness(a: string, b: string): number {
  const [left, right] = [pairs(a), pairs(b)];
  let shared = 0;
  for (const [pair, n] of left) shared += Math.min(n, right.get(pair) ?? 0);
  const total = [...left.values(), ...right.values()].reduce((sum, n) => sum + n, 0);
  return total === 0 ? 0 : (2 * shared) / total;
}

/** Ids carry the time they were made. */
const byAge = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

const titleOf = (item: StoredItem): string => (item.kind === "song" ? item.entry.title : item.title);
/** A file name every system takes: `stem` may come from a file or a person and holds anything. */
function fileNameOf(stem: string, extension: string): string {
  const safe = stem
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\p{C}]/gu, "")
    .replace(/^[\s.]+/u, "")
    .slice(0, 100)
    .replace(/[\s.\p{Cs}]+$/u, "");
  return `${safe || "guitar-tutor"}${extension}`;
}

/** The name a song leaves with: the one its file came with, made safe. */
/** What the import panel shows of the file in hand: the view model, with the reader's own words (marked as the PDF reader's) for a refusal that has them. */
function importVMOf(incoming: Incoming): ImportVM {
  const vm = importVM({ status: incoming.status, failure: incoming.failure, report: incoming.report, selectedTrackId: incoming.trackId });
  return incoming.status === "failed" && incoming.words !== null ? { ...vm, message: `${PDF_NOTE_PREFIX}${incoming.words}` } : vm;
}

function songFileName(fileName: string): string {
  const extension = /\.[a-z0-9]{1,10}$/iu.exec(fileName)?.[0] ?? "";
  return fileNameOf(fileName.slice(0, fileName.length - extension.length), extension);
}

export function createLibrary(core: Core, deps: LibraryDeps): Library {
  const { storage } = core;
  const { importHost } = core.deps;
  const memo = createMemo();
  let status: LibraryState["status"] = "loading";
  let items: readonly StoredItem[] = [];
  let search = "";
  let kind: ItemKind | null = null;
  let message: string | null = null;
  let incoming = IDLE;
  /** The newest import; one that was replaced or canceled is dropped when it finishes. */
  let importing = 0;
  /** A PDF is being read in its worker. */
  let pdfReads = 0;
  /** The file the import worker holds right now. */
  let held: Uint8Array | undefined;
  let writes: Promise<unknown> = Promise.resolve();
  let removed: readonly Removed[] = [];

  const progression = createProgression(core, {
    onChange: () => view.refresh(),
    play: deps.play,
    async add(item) {
      items = [...items, item];
      view.refresh();
      await write(storage.putItem(item));
    },
  });

  /** Remembers a write so that a flush can wait for it. */
  function write(p: Promise<void>): Promise<void> {
    writes = Promise.all([writes, p.catch(() => undefined)]);
    return p;
  }

  // -------------------------------------------------------------------------
  // Files

  /** What reading a file comes to; `words` is the reader's own sentence for a refusal. */
  type FileRead = Awaited<ReturnType<typeof importHost.importFile>> & { words?: string };

  async function readFile(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<FileRead> {
    held = undefined;
    if (isPdf(bytes, fileName)) return readPdfFile(bytes, fileName);
    // The worker takes the bytes it is given for good: it gets a copy.
    const r = await importHost.importFile(new Uint8Array(bytes), fileName);
    if (r.ok) held = bytes;
    return r;
  }

  /**
   * A PDF: the reader makes alphaTex of the drawing of its tab, the import worker imports that like any file, and the
   * report is told what it came from and what the reader was unsure of. The PDF itself is what the Library keeps.
   */
  async function readPdfFile(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<FileRead> {
    const started = core.deps.clock.perfNow();
    const title = fileName.replace(/\.[^.]*$/u, "");
    // The read runs in a worker that is stopped on its time limit, on cancel and when another file replaces it.
    pdfReads++;
    const tab = await core.deps.readPdf(bytes, title).finally(() => pdfReads--);
    const ms = (): number => core.deps.clock.perfNow() - started;
    if (!tab.ok && tab.kind === "cancelled") return { ok: false, reason: "cancelled", detail: tab.message, ms: ms() };
    if (!tab.ok) return { ok: false, reason: PDF_FAILURE[tab.kind], detail: tab.message, ms: ms(), words: tab.message };
    const r = await importHost.importFile(new TextEncoder().encode(tab.alphaTex), `${title}.atex`);
    if (!r.ok) return r;
    held = bytes;
    return { ...r, report: pdfReport(r.report, tab) };
  }

  /** The track a file is added on: the session's pick, and one that can be played. */
  function playedTrackOf(report: ImportReport): string | null {
    const picked = pickTrack(report);
    if (report.tracks.some((t) => t.id === picked && !t.isPercussion)) return picked;
    return report.tracks.find((t) => !t.isPercussion)?.id ?? null;
  }

  /** Prepares a track, reading the file again when the worker no longer has it. */
  async function prepare(bytes: Uint8Array<ArrayBuffer>, fileName: string, trackId: string): Promise<{ ok: true; piece: PreparedPiece } | Refused> {
    let r = held === bytes ? await importHost.prepare(trackId) : undefined;
    if (r === undefined || (!r.ok && r.reason === "reload-needed")) {
      const read = await readFile(bytes, fileName);
      if (!read.ok) return read.reason === "cancelled" ? REPLACED : refuse(read.reason, read.words ?? importVM({ status: "failed", failure: read.reason, report: null, selectedTrackId: null }).message ?? "");
      r = await importHost.prepare(trackId);
    }
    if (r.ok) return { ok: true, piece: r.prepared };
    if (r.reason === "cancelled") return REPLACED;
    return refuse(r.reason, r.reason === "import-timeout" ? "This track took too long to prepare." : "This track could not be prepared for playing. Try another one.");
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

  async function openSong(item: SongItem, wanted: string | undefined): Promise<OpenResult> {
    const { entry, report } = item;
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
    const saved = trackId === entry.trackId ? storedPieceOf(await storage.loadPiece(entry.id), trackId) : undefined;
    if (saved !== undefined) {
      if (item.trackPending === true) await settleTrack(item.entry.id);
      return loadedOf(saved);
    }
    const bytes = storedFileOf(await storage.loadFile(entry.id));
    if (bytes === undefined) return refuse("file-missing", "The file of this song is missing. Import it again.");
    const r = await prepare(bytes, item.fileName, trackId);
    if (!r.ok) return r;
    const now = items.find((x): x is SongItem => x.kind === "song" && x.entry.id === entry.id);
    if (now === undefined) return GONE;
    const next: SongItem = { ...settledOf(now), entry: { ...now.entry, trackId } };
    items = items.map((x) => (x === now ? next : x));
    void write(storage.putItem(next, undefined, { version: PREPARED_VERSION, trackId, piece: r.piece }));
    return loadedOf(r.piece);
  }

  async function open(id: string, trackId?: string): Promise<OpenResult> {
    const item = items.find((x) => itemIdOf(x) === id);
    if (item === undefined) return GONE;
    if (item.kind === "song") return openSong(item, trackId);
    const { recipe, title } = item;
    const made = recipe.kind === "exercise" ? exercisePiece(recipe) : recipe.kind === "drill" ? drillPiece(recipe, title) : progressionPiece(recipe, title);
    return made.ok ? { ok: true, loaded: { itemId: id, kind: item.kind, title, artist: null, piece: made.value, song: null } } : made;
  }

  // -------------------------------------------------------------------------
  // State

  /** The note of where the player was, as the page keeps it: the piece and the bar (UX-10a, "stopped at bar 9"). */
  const stopped = (): string | null => {
    try {
      return core.deps.place?.get() ?? null;
    } catch {
      return null;
    }
  };

  const rows = (): readonly LibraryRow[] => {
    const { savedLenses, items: stats } = core.profile();
    const note = stopped();
    return memo("rows", [items, savedLenses, stats, note], () => {
      const place = placeIn(note);
      const all: LibraryRow[] = items.map((item) => {
        const id = itemIdOf(item);
        const s = Object.hasOwn(stats, id) ? stats[id] : undefined;
        const shared = { id, kind: item.kind, title: titleOf(item), bestBpm: s?.bestBpm ?? null, lastPlayed: s?.lastPlayed ?? null };
        // Past the first bar only: at the first there is nothing to say.
        const at = place !== null && place.id === id && place.bar > 1 ? { stoppedAt: place.bar } : {};
        return item.kind === "song"
          ? {
              ...shared,
              ...at,
              artist: item.entry.artist ?? null,
              source: FORMAT_NAMES[item.entry.format],
              warning: item.report.issues.some((i) => i.severity !== "info"),
              ...(id === DEMO_ID ? { demo: true } : {}),
            }
          : { ...shared, ...at, artist: null, source: KIND_NAMES[item.kind], warning: false };
      });
      for (const l of savedLenses) {
        all.push({ id: l.id, kind: "lens", title: l.name, artist: null, source: KIND_NAMES.lens, bestBpm: null, lastPlayed: null, warning: false });
      }
      return all.sort((a, b) => byAge(b.id, a.id));
    });
  };

  function build(): LibraryState {
    const all = rows();
    const words = search.trim().toLowerCase();
    return {
      status,
      demo: { id: DEMO_ID, here: items.some((x) => itemIdOf(x) === DEMO_ID) },
      rows: memo("found", [all, words, kind], () =>
        all.filter((r) => (kind === null || r.kind === kind) && `${r.title} ${r.artist ?? ""}`.toLowerCase().includes(words)),
      ),
      total: all.length,
      closest: memo("closest", [all, words, kind], () => {
        if (words === "" || all.some((r) => (kind === null || r.kind === kind) && `${r.title} ${r.artist ?? ""}`.toLowerCase().includes(words))) return [];
        return all
          .map((r) => ({ id: r.id, title: r.title, score: Math.max(likeness(words, r.title), likeness(words, `${r.title} ${r.artist ?? ""}`)) }))
          .filter((r) => r.score >= 0.3)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map(({ id, title }) => ({ id, title }));
      }),
      removed: memo("removed", [removed], () => removed.map((r) => r.row)),
      search,
      kind,
      message,
      importing: memo("importing", [incoming], () => ({
        fileName: incoming.fileName,
        vm: importVMOf(incoming),
        canAccept: incoming.status === "done" && incoming.trackId !== null && !incoming.saving,
        saving: incoming.saving,
      })),
      progression: progression.state(),
    };
  }

  // -------------------------------------------------------------------------
  // The demo piece

  /** Whether the demo piece was put into the Library before: "in" once it was, "gone" when it was deleted. Kept on the device. */
  const keptDemo = core.kept("demo");

  /** Reads the demo file that ships with the app into the Library, as any song is added. */
  async function addDemo(): Promise<Outcome> {
    const file = core.deps.demo;
    if (file === undefined) return refuse("no-demo", "There is no demo piece in this copy of the app.");
    const bytes = new TextEncoder().encode(file.text);
    const read = await readFile(bytes, file.fileName);
    if (!read.ok) return refuse(read.reason, "The demo piece could not be read.");
    const playable = read.report.tracks.filter((t) => !t.isPercussion);
    const trackId = playable.find((t) => t.id === read.report.defaultTrackId)?.id ?? playable[0]?.id;
    if (trackId === undefined) return refuse("no-tracks", "The demo piece has no track to play.");
    const prepared = await prepare(bytes, file.fileName, trackId);
    if (!prepared.ok) return prepared;
    const item: SongItem = {
      kind: "song",
      entry: { id: DEMO_ID, title: read.title ?? "Minor blues in B", format: read.report.format, size: bytes.length, addedOn: core.today(), trackId },
      report: read.report,
      fileName: file.fileName,
    };
    await write(storage.putItem(item, bytes, { version: PREPARED_VERSION, trackId, piece: prepared.piece }));
    items = [...items.filter((x) => itemIdOf(x) !== DEMO_ID), item];
    keptDemo.write("in");
    return OK;
  }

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

  function setIncoming(patch: Partial<Incoming>): void {
    incoming = { ...incoming, ...patch };
    view.refresh();
  }

  function failImport(failure: ImportFailure | null, words?: string): Refused {
    setIncoming({ status: "failed", failure, words: words ?? null, report: null, bytes: null, trackId: null, trackTouched: false, saving: false });
    return refuse(failure ?? "unreadable", words ?? importVM({ status: "failed", failure, report: null, selectedTrackId: null }).message ?? "");
  }

  const lensById = (id: string) => core.profile().savedLenses.find((l) => l.id === id);

  const commands: LibraryCommands = {
    ...progression.commands,
    setSearch(text) {
      search = text;
      view.refresh();
    },
    setKind(next) {
      kind = next;
      view.refresh();
    },
    async openItem(id) {
      if (lensById(id) !== undefined) {
        const r = deps.explorer.commands.openSavedLens(id);
        if (r.ok) core.deps.navigate("explore");
        return r;
      }
      if (!items.some((x) => itemIdOf(x) === id)) return refused(GONE);
      message = null;
      view.refresh();
      return deps.openInPlayer(id);
    },
    async deleteItem(id) {
      const row = rows().find((r) => r.id === id);
      const lens = lensById(id);
      if (row !== undefined && lens !== undefined) {
        removed = [{ row, lens }, ...removed].slice(0, REMOVED_MAX);
        core.updateProfile((p) => ({ ...p, savedLenses: p.savedLenses.filter((l) => l.id !== id) }));
        return done();
      }
      const item = items.find((x) => itemIdOf(x) === id);
      if (row === undefined || item === undefined) return refused(GONE);
      // A demo piece that was deleted stays gone, also at the next visit.
      if (id === DEMO_ID) keptDemo.write("gone");
      const emptied = storage.loadFile(id).then(storedFileOf, () => undefined);
      const stats = Object.hasOwn(core.profile().items, id) ? core.profile().items[id] : undefined;
      const deleted = emptied.then(() => storage.deleteItem(id));
      removed = [{ row, item, stats, emptied: deleted.then(() => emptied, () => emptied) }, ...removed].slice(0, REMOVED_MAX);
      items = items.filter((x) => itemIdOf(x) !== id);
      deps.onItemChanged(id, null);
      if (Object.hasOwn(core.profile().items, id)) {
        core.updateProfile((p) => ({ ...p, items: Object.fromEntries(Object.entries(p.items).filter(([x]) => x !== id)) }));
      }
      done();
      await write(deleted);
      return OK;
    },
    async restoreItem(id) {
      const back = removed.find((r) => r.row.id === id);
      if (back === undefined) return refused(refuse("not-found", "That can no longer be put back."));
      if ("lens" in back && core.profile().savedLenses.length >= PROFILE_LIMITS.savedLenses) return refused(refuse("library-full", LENSES_FULL));
      removed = removed.filter((r) => r !== back);
      if (id === DEMO_ID) keptDemo.write("in");
      if ("lens" in back) {
        core.updateProfile((p) => {
          const others = p.savedLenses.filter((l) => l.id !== id);
          const at = others.findIndex((l) => byAge(l.id, id) > 0);
          return { ...p, savedLenses: at < 0 ? [...others, back.lens] : [...others.slice(0, at), back.lens, ...others.slice(at)] };
        });
        return done();
      }
      const { item, stats, emptied } = back;
      items = [...items, item];
      if (stats !== undefined) core.updateStats(id, () => stats);
      done();
      await write(emptied.then((file) => storage.putItem(item, file)));
      return OK;
    },
    async bringBackDemo() {
      if (items.some((x) => itemIdOf(x) === DEMO_ID)) return OK;
      const added = await addDemo();
      if (!added.ok) return refused(added);
      removed = removed.filter((r) => r.row.id !== DEMO_ID);
      return done();
    },
    async renameItem(id, title) {
      const name = clipText(title, NAME_MAX_CHARS).trim();
      if (name === "") return refused(refuse("no-name", "Give it a name."));
      if (lensById(id) !== undefined) {
        core.updateProfile((p) => ({ ...p, savedLenses: p.savedLenses.map((l) => (l.id === id ? { ...l, name: typed(name, PROFILE_LIMITS.nameChars) } : l)) }));
        return done();
      }
      const item = items.find((x) => itemIdOf(x) === id);
      if (item === undefined) return refused(GONE);
      const next: StoredItem = item.kind === "song" ? { ...item, entry: { ...item.entry, title: name } } : { ...item, title: name };
      items = items.map((x) => (x === item ? next : x));
      deps.onItemChanged(id, name);
      done();
      await write(storage.putItem(next));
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
    async importFile(file) {
      const mine = ++importing;
      // A PDF still being read for the file this one replaces is stopped, not waited for.
      if (pdfReads > 0) core.deps.cancelPdf();
      message = null;
      const fileName = clipText(file.name, NAME_MAX_CHARS);
      incoming = { ...IDLE, fileName, status: "reading" };
      view.refresh();
      if (file.size > MAX_FILE_BYTES) return failImport("file-too-large");
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        return mine === importing ? failImport(null) : REPLACED;
      }
      if (mine !== importing) return REPLACED;
      const r = await readFile(bytes, file.name);
      if (mine !== importing) return REPLACED;
      if (!r.ok) return failImport(r.reason === "cancelled" ? null : r.reason, r.words);
      const trackId = playedTrackOf(r.report);
      if (trackId === null) return failImport("no-tracks");
      const plainName = fileName.replace(/\.[^.]+$/, "");
      setIncoming({ status: "done", report: r.report, bytes, trackId, title: r.title ?? plainName, artist: r.artist ?? null });
      return OK;
    },
    chooseTrack(trackId) {
      if (incoming.report !== null && trackRows(incoming.report, null).some((t) => t.id === trackId && t.choosable)) setIncoming({ trackId, trackTouched: true });
    },
    noteAdded(ids) {
      const found = items.filter((x) => ids.includes(itemIdOf(x)));
      const added = found.map(itemIdOf);
      const [only] = found;
      if (only === undefined) return;
      const from = core.screen();
      const text = found.length === 1 ? `Added ${titleOf(only)} to your Library` : `Added ${String(found.length)} files to your Library`;
      core.showToast(text, async () => {
        for (const id of added) await takeOut(id, from);
        return OK;
      });
    },
    async acceptImport(how) {
      const { report, bytes, trackId, fileName } = incoming;
      if (incoming.saving || report === null || bytes === null || trackId === null || fileName === null) return refused(refuse("nothing-to-add", "Choose a file first."));
      const mine = importing;
      setIncoming({ saving: true });
      const r = await prepare(bytes, fileName, trackId);
      if (mine !== importing) return REPLACED;
      if (!r.ok) {
        setIncoming({ saving: false });
        return refused(r);
      }
      const { title, artist, trackTouched } = incoming;
      const id = core.deps.newId();
      // One of several, with more than one track to play and none chosen: its list opens the first time it is played (UX-13a).
      const pending = how === "quiet" && !trackTouched && playableCount(report) > 1;
      const item: SongItem = {
        kind: "song",
        entry: { id, title, ...(artist === null ? {} : { artist }), format: report.format, size: bytes.length, addedOn: core.today(), trackId },
        report,
        fileName,
        ...(pending ? { trackPending: true as const } : {}),
      };
      await write(storage.putItem(item, bytes, { version: PREPARED_VERSION, trackId, piece: r.piece }));
      items = [...items, item];
      if (mine === importing) incoming = IDLE;
      const from = core.screen();
      if (how !== "quiet") core.showToast(`Added ${title} to your Library`, () => takeOut(id, from));
      done();
      // Opened after the note: the note's Undo goes back to where the player was, not to the piece.
      if (how === "open") {
        const opened = await commands.openItem(id);
        if (!opened.ok) return { ...opened, id };
      }
      return { ok: true, id };
    },
    cancelImport() {
      importing++;
      if (pdfReads > 0) core.deps.cancelPdf();
      if (incoming.status !== "idle") {
        importHost.cancel();
        held = undefined;
      }
      incoming = IDLE;
      view.refresh();
    },
  };

  const view = createView(build, commands);
  core.onChange(() => view.refresh());

  return {
    ...view,
    async load() {
      const stored = (await storage.loadItems()).flatMap((v) => storedItemOf(v) ?? []);
      // Anything added while the storage was opening stays.
      const early = new Set(items.map(itemIdOf));
      items = [...stored.filter((x) => !early.has(itemIdOf(x))), ...items];
      // The first visit puts the demo piece in; after it was in once, it comes back only from Settings.
      if (core.deps.demo !== undefined && keptDemo.read() === null) {
        if (items.some((x) => itemIdOf(x) === DEMO_ID)) keptDemo.write("in");
        else await addDemo().catch(() => undefined);
      }
      status = "ready";
      view.refresh();
    },
    open,
    add(item) {
      items = [...items, item];
      view.refresh();
      void write(storage.putItem(item));
    },
    titles: () => memo("titles", [items], () => new Map(items.map((x) => [itemIdOf(x), titleOf(x)]))),
    settled: async () => void (await writes),
  };
}
