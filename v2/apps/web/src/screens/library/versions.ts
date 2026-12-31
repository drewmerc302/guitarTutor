import { songKey, type LibraryRow, type SongSort } from "../../session";
import { songKind } from "./itemType";

/** One row of the page: a song with every version of it that is shown, or something saved, which has the one. */
export interface Song {
  readonly key: string;
  /** The version that the row opens and tells of. */
  readonly lead: LibraryRow;
  /** All of them, the lead first. */
  readonly versions: readonly LibraryRow[];
}

/** How much a version gives to play with: a tab with its rhythm before one read off a page, and that before words with chords. */
const rank = (r: LibraryRow): number => (songKind(r) === "sheet" ? 3 : r.source === "PDF" ? 2 : r.source.startsWith("Guitar Pro") ? 0 : 1);

/** The version to open first: one whose rhythm holds, of those the one played last, else the one that gives the most, without warnings if there is one. */
const before = (a: LibraryRow, b: LibraryRow, place: (id: string) => number): number =>
  Number(a.broken === true) - Number(b.broken === true) || Number(a.lastPlayed === null) - Number(b.lastPlayed === null) || (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? "") || place(a.id) - place(b.id) || rank(a) - rank(b) || Number(a.warning) - Number(b.warning);

/**
 * The rows with the versions of a song brought together. They keep the order they come in: a song stands where its newest version
 * does when the newest are first, and where the one it opens does otherwise.
 */
export function songsOf(rows: readonly LibraryRow[], lately: readonly string[], sort: SongSort = "added", turned = false): readonly Song[] {
  const places = new Map(lately.map((id, i) => [id, i]));
  const place = (id: string): number => places.get(id) ?? lately.length;
  const groups = new Map<string, { row: LibraryRow; at: number }[]>();
  rows.forEach((row, at) => {
    const key = songKey(row);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [{ row, at }]);
    else group.push({ row, at });
  });
  const songs = [...groups].map(([key, group]) => {
    const versions = group.length === 1 ? group : [...group].sort((a, b) => before(a.row, b.row, place));
    const [lead] = versions as [{ row: LibraryRow; at: number }];
    const ats = group.map((g) => g.at);
    return { at: sort !== "added" ? lead.at : turned ? Math.max(...ats) : Math.min(...ats), song: { key, lead: lead.row, versions: versions.map((v) => v.row) } };
  });
  return songs.sort((a, b) => a.at - b.at).map((s) => s.song);
}

/** Finds the row of an item in the page, as the one it opens or as another version. */
export const rowOf = (id: string): string => `:is([data-row-id="${CSS.escape(id)}"], [data-versions~="${CSS.escape(id)}"])`;
