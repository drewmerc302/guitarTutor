/**
 * What is kept between visits (02 section 9): the library, with file bytes
 * and prepared pieces apart so that listing it stays quick, and one profile
 * document.
 */

import type { ExerciseSettings, ImportReport, ItemStats, Key, KeyMode, Lens, LibraryEntry, MidiNote, NoteName, SavedLens, SpeedTrainer } from "@gt/contracts";
import type { ChordSheet } from "@gt/pdftab";
import type { Band } from "../band";
import type { SongTiming } from "../timing";
import type { PreparedPiece } from "../host/protocol";
import type { Bookmark, DrillOrder, DrillThing, LickPlace, SongSection } from "../types";

/** Changes when the way a piece is prepared changes: older prepared data is then made again from the file. */
export const PREPARED_VERSION = 3;
/** The version before a tab without a timing went by at the tempo its file says, or at 80: still good for a song that has its timing. */
export const PREPARED_TIMED_VERSION = 2;
/** The version before the other tracks of a song were kept with it: still good for a song that has none. */
export const PREPARED_ALONE_VERSION = 1;

/** What an exercise is made from; the piece itself is made again when it is opened. */
export interface ExerciseRecipe {
  kind: "exercise";
  lens: Lens;
  settings: ExerciseSettings;
  bpm: number;
  tuning: MidiNote[];
  capo: number;
}

/**
 * What a drill through the keys is made from: one thing moved through twelve keys. It is kept with the
 * exercises. `mode` is the mode of the key the app was in, which the notes of a scale are spelled in.
 */
export interface DrillRecipe {
  kind: "drill";
  thing: DrillThing;
  order: DrillOrder;
  start: NoteName;
  mode: KeyMode;
  bpm: number;
  tuning: MidiNote[];
  capo: number;
}

/** A lick, or a blues with licks in its parts (`null` is a part of the player's own), by the names they have in the app. */
export interface LicksRecipe {
  kind: "licks";
  tonic: NoteName;
  bpm: number;
  /** One for a lick by itself. */
  parts: (string | null)[];
  place: LickPlace;
  tuning: MidiNote[];
  capo: number;
}

/** What a progression is made from. Chords are names ("Am7"); `voicing` is the index of a fixed voicing; `frets`, by string from the first, is the shape itself where it is another one. */
export interface ProgressionRecipe {
  kind: "progression";
  key: Key;
  chords: { name: string; bars: number; voicing: number | null; frets?: (number | null)[] }[];
  patternId: string;
  bpm: number;
  tuning: MidiNote[];
  capo: number;
  /** What plays along; left out when it is the strumming alone, as in every progression saved before there was a band. */
  band?: Band;
  /** How the Progressions page was set up, to open it so again. Left out on a drill on one chord, and on what was saved before it was kept. */
  page?: Record<string, unknown>;
}

/** What a chord or a set of triads on the neck is set to beyond its lens, and which of the views of it is on. */
export interface NeckSetup {
  /** 0-based place among the positions, the shapes of an arpeggio or the voicings of a chord. */
  index: number;
  /** The strings the triads are on, first the highest; "all" for every set. */
  strings: readonly [number, number, number] | "all";
  /** The inversion shown while the triads are on all strings. */
  inversion: 0 | 1 | 2;
  /** Whether the inversions are told apart by color. */
  compare: boolean;
  /** The first of the two triads that are practiced alone, by its place up the neck; left out where all of them are. */
  pair?: number;
  /** The number of the tone that is lowest in the shapes of a chord, 1 the root. */
  lowest: number | "any";
  /** The shapes of a chord as a chart, not on the neck. */
  chart: boolean;
}

/** What a drill was set up with beyond its recipe, to put it back on its page. */
export interface SavedSetup {
  /** What was on the neck, where the recipe does not say: a chord and triads are kept as the shapes they are. */
  lens?: Lens;
  neck?: NeckSetup;
  /** The strumming pattern of a chord. */
  pattern?: string;
  trainer?: SpeedTrainer;
}

/** An imported song: the contract's entry and the import report. */
export interface SongItem {
  kind: "song";
  entry: LibraryEntry;
  report: ImportReport;
  /** The name of the file, to give it back under. */
  fileName: string;
  /** The hash of the file as it came (`hashBytes`), to tell that the same file is added again; the one that is kept has no audio in it (`withoutAudio`). Items stored before it existed get it when the Library is first loaded. */
  hash?: string;
  /**
   * Set while the track was only picked for the player, not chosen: the file was added with others, so its list of tracks opens the first time it is
   * played (UX-13a). Left out once a track was chosen, and on every item stored before this existed, so that those count as chosen.
   */
  trackPending?: true;
  /** Set once the player named the song, or its folders did when it was added: its names are not read from the file any more. */
  named?: true;
  /** The places the player named; left out on items stored before there were any. */
  bookmarks?: readonly Bookmark[];
  /** The names in the file, empty when it has none; left out on items stored before they were kept, until they are read from the piece. */
  sections?: readonly SongSection[];
  /** How many bars the file has; left out on items stored before it was kept, until it is read from the piece. */
  bars?: number;
  /** The words and chords of a song that came as a chord sheet. It has no track: Practice plays it, not the player. */
  sheet?: ChordSheet;
  /** How long each of its chords lasts, once the player has tapped them along with the recording. */
  timing?: SongTiming;
}

/** A saved exercise (also a drill through the keys) or progression. The contract's `LibraryEntry` needs a file format, so these carry their own few fields. */
export interface MadeItem {
  kind: "exercise" | "progression";
  id: string;
  title: string;
  addedOn: LibraryEntry["addedOn"];
  recipe: ExerciseRecipe | DrillRecipe | ProgressionRecipe | LicksRecipe;
  /** Left out on what was saved before it was kept. */
  setup?: SavedSetup;
  /** Set once the player named it: its title does not follow what is in it any more. */
  named?: true;
}

/** One library item as stored. Saved lenses live in the profile. */
export type StoredItem = SongItem | MadeItem;

/** A deleted thing while it can still be put back. It stands in the place of the item, under its id: the file and the piece of a song stay where they are. */
export interface GoneItem {
  kind: "gone";
  id: string;
  /** When it was deleted, ms since 1970. */
  at: number;
  was: StoredItem | { kind: "lens"; lens: SavedLens };
  /** Its practice figures; left out when it had none. */
  stats?: ItemStats;
}

/** A prepared piece with what it was prepared from. */
export interface StoredPiece {
  version: number;
  trackId: string;
  piece: PreparedPiece;
}

/** The store itself. Every method may reject; what is read back is not trusted (see `validate.ts`). */
export interface AppStorage {
  /** Every item, without files and pieces. */
  loadItems(): Promise<unknown[]>;
  loadProfile(): Promise<unknown>;
  loadFile(id: string): Promise<unknown>;
  loadPiece(id: string): Promise<unknown>;
  /** Writes an item, and its file and prepared piece when given, all or nothing. */
  putItem(item: StoredItem | GoneItem, file?: Uint8Array<ArrayBuffer>, piece?: StoredPiece): Promise<void>;
  /** Removes an item with its file and piece. */
  deleteItem(id: string): Promise<void>;
  /** True while the last write to the browser's storage was refused for lack of room (it was kept in memory for the visit instead). */
  noRoom?(): boolean;
  /**
   * True when the stored profile could not be loaded this visit, because the load failed or the storage never opened.
   * Whatever is stored may be good, so nothing that stands in for it may be kept past the visit. Settled once
   * `loadProfile` has answered.
   */
  profileUnread?(): boolean;
  /** True while the browser's storage has yet to take the last profile: it is only kept in memory, and gone when the page closes. */
  profileOwed?(): boolean;
  putProfile(doc: unknown): Promise<void>;
  /** Puts a profile that could not be read aside, so that the next save does not destroy it. */
  keepRejectedProfile(doc: unknown): Promise<void>;
  close(): void;
}

/** The id of a stored item. */
export const itemIdOf = (item: StoredItem | GoneItem): string => (item.kind === "song" ? item.entry.id : item.id);
