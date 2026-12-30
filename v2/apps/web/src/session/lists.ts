/** The player's own lists of songs. A song can be in several of them; a list holds the ids of its versions, so a new name does not take a song out of it. */

import { clipText } from "./host/protocol";

export interface KeptList {
  readonly id: string;
  readonly name: string;
  readonly songs: readonly string[];
}

/** The longest name of a list: it stands in a row with the others. */
export const LIST_NAME_CHARS = 40;

/** The name of the note they are kept in. */
export const LISTS_NOTE = "song-lists";

/** What a player starts with; each can be renamed and deleted as any other. */
const READY_MADE: readonly KeptList[] = [
  { id: "working-on", name: "Working on these", songs: [] },
  { id: "can-play", name: "Songs I can play", songs: [] },
];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** A name as it is kept: one line, not too long. */
export const listName = (typed: string): string => clipText(typed.replace(/\s+/gu, " ").trim(), LIST_NAME_CHARS).trim();

/** The lists of a note, whatever it holds; the ready-made ones where there is none that can be read. */
export function listsIn(text: string | null | undefined): readonly KeptList[] {
  let read: unknown;
  try {
    read = JSON.parse(text ?? "null");
  } catch {
    return READY_MADE;
  }
  if (!Array.isArray(read)) return READY_MADE;
  const lists = new Map<string, KeptList>();
  for (const v of read as unknown[]) {
    if (!isObj(v) || typeof v.id !== "string" || v.id === "" || typeof v.name !== "string" || !Array.isArray(v.songs)) continue;
    const name = listName(v.name);
    if (name !== "") lists.set(v.id, { id: v.id, name, songs: [...new Set(v.songs.filter((x): x is string => typeof x === "string"))] });
  }
  return [...lists.values()];
}

const alike = (a: string, b: string): boolean => a.localeCompare(b, "en", { sensitivity: "base" }) === 0;
/** The list with this name, however its letters are written. */
export const calledList = (lists: readonly KeptList[], name: string): KeptList | undefined => lists.find((l) => alike(l.name, name));

/** The lists of a saved copy with those that are here: one list where they are the same, with the songs of both. `replaced` names the item that stands for one that went. */
export function joinedLists(copied: readonly KeptList[], here: readonly KeptList[], replaced: ReadonlyMap<string, string>): readonly KeptList[] {
  const mine = here.map((l) => ({ ...l, songs: l.songs.map((id) => replaced.get(id) ?? id) }));
  const joined = new Set<KeptList>();
  const both = copied.map((l) => {
    const same = mine.find((m) => m.id === l.id) ?? calledList(mine, l.name);
    if (same === undefined) return l;
    joined.add(same);
    return { ...l, songs: [...new Set([...l.songs, ...same.songs])] };
  });
  return [...both, ...mine.filter((m) => !joined.has(m))];
}
