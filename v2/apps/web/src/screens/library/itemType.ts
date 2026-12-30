import type { LibraryRow } from "../../session";

/** The two kinds of song, by what opening one shows: a tab that plays itself on the neck, or words with chords over them. */
export type SongKind = "tab" | "sheet";
export const songKind = (row: Pick<LibraryRow, "sheet">): SongKind => (row.sheet === true ? "sheet" : "tab");

/** What each kind is called on a row and over the list, and what it is. */
export const SONG_KINDS: Readonly<Record<SongKind, { one: string; many: string; line: string; none: string }>> = {
  tab: {
    one: "Animated tab",
    many: "Animated tabs",
    line: "An animated tab plays itself: every note lights up on the neck, with the finger to use.",
    none: "No animated tabs yet. Add a Guitar Pro or PDF tab.",
  },
  sheet: {
    one: "Chord sheet",
    many: "Chord sheets",
    line: "A chord sheet shows the words with the chords over them, to strum along with.",
    none: "No chord sheets yet. Add a PDF that has chords over the words.",
  },
};

/** The file an item came from, in the word its row shows and the songs are sorted out by: the versions of Guitar Pro are one type. */
export function fileType({ source, sheet }: Pick<LibraryRow, "source" | "sheet">): string {
  if (sheet === true) return "PDF";
  return source.startsWith("Guitar Pro") ? "Guitar Pro" : source;
}

/** The types of file the songs came from, most songs first; the songs that come with the app came from none. */
export function typesIn(rows: readonly LibraryRow[]): readonly { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.demo !== true) counts.set(fileType(r), (counts.get(fileType(r)) ?? 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}
