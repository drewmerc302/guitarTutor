import { safeText } from "../../design/text";
import type { LibraryRow } from "../../session";

/** What the buttons of one row are called. */
export interface RowLabel {
  /** The item in the names of its Rename, Export, Delete and Undo buttons: the title, and more only where two items would sound the same. */
  name: string;
  /** The item in the name of its open button: the title and the artist. */
  open: string;
}

/** Longest title or artist in a name: a screen reader has no use for the rest. */
const NAME_CHARS = 60;

/** Row ids by the text they would have, for those texts that more than one row would have. */
function shared(texts: ReadonlyMap<string, string>): Set<string> {
  const count = new Map<string, number>();
  for (const text of texts.values()) count.set(text, (count.get(text) ?? 0) + 1);
  return new Set([...texts].filter(([, text]) => (count.get(text) ?? 0) > 1).map(([id]) => id));
}

/**
 * Names for every row of `rows`, safe to show. Two items with the same title are told
 * apart by artist, then by what they came from, then by place among the same ones.
 */
export function rowLabels(rows: readonly LibraryRow[]): Map<string, RowLabel> {
  const title = new Map<string, string>();
  const withArtist = new Map<string, string>();
  const withSource = new Map<string, string>();
  for (const row of rows) {
    const t = safeText(row.title, NAME_CHARS);
    const a = row.artist === null ? "" : safeText(row.artist, NAME_CHARS);
    const byArtist = a === "" ? t : `${t} by ${a}`;
    title.set(row.id, t);
    withArtist.set(row.id, byArtist);
    withSource.set(row.id, `${byArtist}, ${safeText(row.source, NAME_CHARS)}`);
  }
  const sameTitle = shared(title);
  const sameArtist = shared(withArtist);
  const sameSource = shared(withSource);
  // Place among the items that still sound the same, in the order of the list.
  const place = new Map<string, { n: number; of: number }>();
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    if (!sameSource.has(row.id)) continue;
    const key = withSource.get(row.id) ?? "";
    groups.set(key, [...(groups.get(key) ?? []), row.id]);
  }
  for (const ids of groups.values()) ids.forEach((id, i) => place.set(id, { n: i + 1, of: ids.length }));

  const labels = new Map<string, RowLabel>();
  for (const row of rows) {
    const id = row.id;
    const at = place.get(id);
    const full = at === undefined ? (withSource.get(id) ?? "") : `${withSource.get(id) ?? ""}, ${String(at.n)} of ${String(at.of)}`;
    // The open button always says the artist; the others only when the title alone would not do.
    const open = sameArtist.has(id) ? full : (withArtist.get(id) ?? "");
    const name = !sameTitle.has(id) ? (title.get(id) ?? "") : sameArtist.has(id) ? full : (withArtist.get(id) ?? "");
    labels.set(id, { name, open });
  }
  return labels;
}
