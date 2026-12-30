/**
 * A saved copy: one file with everything in it, to load on this device again or on another. It is a zip (`zip.ts`) with
 * a list, `copy.json`, and every song's own file, without the audio a Guitar Pro file may hold. Its name does not end in .zip: Safari on a Mac unpacks a
 * zip as soon as it is downloaded, and what is left then cannot be loaded.
 *
 * The copies from before were the profile alone, as text; they still load.
 */

import type { IsoDate, Profile } from "@gt/contracts";
import { MAX_PROFILE_CHARS, exportProfile, importProfile, migrate } from "@gt/persistence";
import { isIsoDate } from "@gt/practice";
import { refuse } from "./core";
import { readEntries } from "./storage/drills";
import type { StoredItem } from "./storage/types";
import { storedItemOf } from "./storage/validate";
import type { CopyHolds, FileLike, Outcome } from "./types";
import { filesIn, firstName, zipOf, type ZipFile } from "./zip";

const LIST = "copy.json";
const APP = "guitar-tutor";
const VERSION = 1;
/** The most one copy holds: it is made and read in memory. */
const MAX_COPY_BYTES = 1024 * 1024 * 1024;

/** An item and, for a song, its file; a song whose file could not be read goes without. */
export interface CopiedItem {
  item: StoredItem;
  file?: Uint8Array<ArrayBuffer>;
}

/** What is in a copy. */
export interface Copy {
  /** The day it was saved. */
  savedOn: IsoDate;
  profile: Profile;
  items: readonly CopiedItem[];
  /** The demo songs that were deleted, by id: they stay deleted. */
  goneDemos: readonly string[];
  /** The small texts the app keeps beside the profile, by name; who reads one makes sure of what it says. */
  notes: Readonly<Record<string, string>>;
}

export type ReadCopy =
  /** `unread`: how many items made no sense and are left out. */
  | { ok: true; copy: Copy; unread: number }
  /** A copy from before there were songs in them. */
  | { ok: true; profile: Profile }
  | Extract<Outcome, { ok: false }>;

const NOT_OURS = refuse("not-a-copy", "This is not a copy saved by Guitar Tutor, so nothing was changed.");
const DAMAGED = refuse("damaged", "This copy is damaged or cut short, so nothing was changed.");
const NEWER = refuse("unknown-version", "This copy comes from a newer Guitar Tutor, so nothing was changed.");

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);

/** The bytes of a copy. `fileName` makes the name of a song's file safe. */
export function writeCopy(copy: Copy, fileName: (name: string) => string): { ok: true; bytes: Uint8Array<ArrayBuffer> } | Extract<Outcome, { ok: false }> {
  const files: ZipFile[] = [];
  const items = copy.items.map(({ item, file }, i) => {
    if (file === undefined) return { item };
    // The number keeps two songs of one name apart.
    const name = `songs/${String(i + 1).padStart(4, "0")} ${fileName(item.kind === "song" ? item.fileName : item.title)}`;
    files.push({ name, bytes: file });
    return { item, file: name };
  });
  const { savedOn, goneDemos, notes } = copy;
  const text = JSON.stringify({ app: APP, version: VERSION, savedOn, profile: JSON.parse(exportProfile(copy.profile)) as unknown, items, goneDemos, notes });
  const all = [{ name: LIST, bytes: new TextEncoder().encode(text) }, ...files];
  if (all.reduce((n, f) => n + f.bytes.length, 0) > MAX_COPY_BYTES) {
    return refuse("too-big", "Your songs take more than 1 GB, which is more than one copy holds.");
  }
  return { ok: true, bytes: zipOf(all) };
}

/** What is in a file, all of it checked, or why nothing is. */
export async function readCopy(file: FileLike): Promise<ReadCopy> {
  if (file.size > MAX_COPY_BYTES * 1.1) return NOT_OURS;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return refuse("unreadable", "The file could not be read.");
  }
  const first = firstName(bytes);
  if (first === undefined) return bytes.length > MAX_PROFILE_CHARS ? NOT_OURS : oldCopy(new TextDecoder().decode(bytes));
  if (first !== LIST) return NOT_OURS;
  const files = filesIn(bytes);
  const text = files?.get(LIST);
  if (files === undefined || text === undefined) return DAMAGED;
  let read: unknown;
  try {
    read = JSON.parse(new TextDecoder().decode(text));
  } catch {
    return DAMAGED;
  }
  if (!isObj(read) || read.app !== APP) return NOT_OURS;
  if (typeof read.version === "number" && read.version > VERSION) return NEWER;
  const profile = migrate(read.profile);
  if (!profile.ok) return profile.reason === "unknown-version" ? NEWER : DAMAGED;
  if (typeof read.savedOn !== "string" || !isIsoDate(read.savedOn)) return DAMAGED;

  const items: CopiedItem[] = [];
  const all = list(read.items);
  for (const x of all) {
    const item = isObj(x) ? storedItemOf(x.item) : undefined;
    if (item === undefined || !isObj(x)) continue;
    const song = typeof x.file === "string" ? files.get(x.file) : undefined;
    items.push(song === undefined ? { item } : { item, file: song });
  }
  return {
    ok: true,
    unread: all.length - items.length,
    copy: {
      savedOn: read.savedOn,
      profile: profile.value,
      items,
      goneDemos: list(read.goneDemos).filter((x): x is string => typeof x === "string"),
      notes: Object.fromEntries(Object.entries(isObj(read.notes) ? read.notes : {}).filter((x): x is [string, string] => typeof x[1] === "string")),
    },
  };
}

function oldCopy(text: string): ReadCopy {
  const r = importProfile(text);
  if (r.ok) return { ok: true, profile: r.value };
  return r.reason === "unknown-version" ? NEWER : NOT_OURS;
}

/** The name of the note the history's sessions are in. */
export const SESSIONS_NOTE = "practice-log";

/** What a copy holds, in numbers. */
export function holdsOf(copy: Copy, unread = 0): CopyHolds {
  const songs = copy.items.flatMap(({ item, file }) => (item.kind === "song" ? [{ item, file }] : []));
  let sessions = 0;
  try {
    sessions = readEntries(JSON.parse(copy.notes[SESSIONS_NOTE] ?? "null")).length;
  } catch {
    // Not a list any more: there are none to count.
  }
  return {
    savedOn: copy.savedOn,
    songs: songs.length,
    bookmarks: songs.reduce((n, { item }) => n + (item.bookmarks?.length ?? 0), 0),
    saved: copy.items.length - songs.length + copy.profile.savedLenses.length,
    bestTempos: Object.values(copy.profile.items).filter((s) => (s?.bestBpm ?? null) !== null).length,
    sessions,
    withoutFile: songs.filter((s) => s.file === undefined).length,
    unread,
  };
}
