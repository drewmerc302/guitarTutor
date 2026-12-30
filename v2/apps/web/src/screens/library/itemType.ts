import { artistKey, songKey, type LibraryRow } from "../../session";

/** The two kinds of song, by what opening one shows: a tab that plays itself on the neck, or words with chords over them. */
export type SongKind = "tab" | "sheet";
export const songKind = (row: Pick<LibraryRow, "sheet">): SongKind => (row.sheet === true ? "sheet" : "tab");

/** What each kind is called on a row and over the list, and what is said when there is none. */
export const SONG_KINDS: Readonly<Record<SongKind, { one: string; many: string; none: string }>> = {
  tab: {
    one: "Animated tab",
    many: "Animated tabs",
    none: "No animated tabs yet. Add a Guitar Pro or PDF tab.",
  },
  sheet: {
    one: "Chord sheet",
    many: "Chord sheets",
    none: "No chord sheets yet. Add a PDF that has chords over the words.",
  },
};

/** How many songs these rows are: the versions of one are counted once. */
export const songCount = (rows: readonly LibraryRow[]): number => new Set(rows.map(songKey)).size;

/** The file an item came from, in the word its row shows and the songs are sorted out by: the versions of Guitar Pro are one type. */
export function fileType({ source, sheet }: Pick<LibraryRow, "source" | "sheet">): string {
  if (sheet === true) return "PDF";
  return source.startsWith("Guitar Pro") ? "Guitar Pro" : source;
}

/** Who the songs are by, A to Z, each under the name most of them have; the songs that name nobody are last, with an empty name. */
export function artistsIn(rows: readonly LibraryRow[]): readonly { key: string; name: string; count: number }[] {
  const by = new Map<string, LibraryRow[]>();
  for (const r of rows) {
    const key = artistKey(r.artist);
    const those = by.get(key);
    if (those === undefined) by.set(key, [r]);
    else those.push(r);
  }
  const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return [...by]
    .map(([key, those]) => {
      const names = new Map<string, number>();
      for (const { artist } of those) names.set(artist ?? "", (names.get(artist ?? "") ?? 0) + 1);
      const [name] = [...names].sort((a, b) => b[1] - a[1])[0] ?? [""];
      return { key, name: key === "" ? "" : name, count: songCount(those) };
    })
    .sort((a, b) => Number(a.key === "") - Number(b.key === "") || order.compare(a.key, b.key));
}

/** The types of file the songs came from, most songs first; the songs that come with the app came from none. */
export function typesIn(rows: readonly LibraryRow[]): readonly { type: string; count: number }[] {
  const own = rows.filter((r) => r.demo !== true);
  return [...new Set(own.map(fileType))].map((type) => ({ type, count: songCount(own.filter((r) => fileType(r) === type)) })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}
