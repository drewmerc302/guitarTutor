/** Which items of the Library are one song: a Guitar Pro file, a PDF tab and a chord sheet of it are versions of the same one. */

import type { LibraryRow } from "./types";

/** A name with nothing left of how it is written: no capitals, accents or marks, "&" and "'n'" as "and", and no "The" before it. */
function bare(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&|(?<![\p{L}\p{N}])n(?![\p{L}\p{N}])/gu, " and ")
    .trim();
  const letters = words.replace(/^the\s+/u, "").replace(/[^\p{L}\p{N}]/gu, "");
  return letters === "" ? words : letters;
}

/** The same for every way an artist is written; empty for none. */
export const artistKey = (artist: string | null): string => bare(artist ?? "");

/** The same for files that have the same name but for its ending; empty for none. */
export const fileKey = ({ file = "" }: Pick<LibraryRow, "file">): string => bare(file.replace(/\.[^.]*$/u, ""));

const known = new WeakMap<object, string>();

/**
 * The same for every version of one song: they have its title and its artist. Without an artist a title is not enough, since
 * "Exercise 1" may be anybody's: the files must have the same name too, but for its ending. An item with neither is a song of its
 * own, as the ones that come with the app are.
 */
export function songKey(row: Pick<LibraryRow, "id" | "kind" | "title" | "artist" | "demo" | "file">): string {
  const made = known.get(row);
  if (made !== undefined) return made;
  const artist = artistKey(row.artist);
  const file = fileKey(row);
  // No key of a title and an artist has two bars in it.
  const key = row.kind !== "song" || row.demo === true || (artist === "" && file === "") ? row.id : artist === "" ? `${bare(row.title)}||${file}` : `${bare(row.title)}|${artist}`;
  known.set(row, key);
  return key;
}
