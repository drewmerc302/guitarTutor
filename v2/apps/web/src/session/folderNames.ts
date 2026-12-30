/**
 * The names of songs from the folders they are kept in, "The Paper Boats/Row Them Home/tab.gp". Folders can mean anything, so the files
 * have to show that these are an artist and a song: most of those that name both must name the two folders they are in.
 */

import { likeness } from "./likeness";
import { alike, namesInFile, plain, type SongNames } from "./names";

/** What the folders say of a file. */
export interface FolderNames {
  /** `null` where the folder is not named after the song: the file has the title. */
  readonly title: string | null;
  readonly artist: string;
}

/** From here on a title that was typed with a slip is still the same one: "Row Tehm Home". */
const SAME_WITH_A_SLIP = 0.6;

interface Placed {
  readonly path: string;
  readonly dirs: readonly string[];
  readonly file: SongNames;
}

/** The first letters of the words: "The Paper Boats" as "tpb". */
const initials = (name: string): string => plain(name.split(/[\s&]+/u).map((word) => /[\p{L}\p{N}]/u.exec(word)?.[0] ?? "").join(""));

/** Whether a file has the artist its folder has: written out, in part, with more to it, as initials or with a slip. */
function isBy(folder: string, artist: string): boolean {
  const [whole, part] = [plain(folder), plain(artist)];
  if (alike(folder, artist) || (part.length >= 2 && part === initials(folder))) return true;
  if (Math.min(whole.length, part.length) < 4) return false;
  return whole.includes(part) || part.includes(whole) || likeness(folder, artist) >= SAME_WITH_A_SLIP;
}

/** Whether a file has the title its folder has, alone or with what part of the song it is after it. */
function isOf(folder: string, title: string): boolean {
  if (alike(folder, title)) return true;
  // A name of a few letters begins many others: only a mark after it ends it, "You - rhythm" and not "Your Song".
  if (title.toLowerCase().startsWith(folder.toLowerCase()) && /^\s*[-(]/u.test(title.slice(folder.length))) return true;
  return folder.length >= 4 && likeness(folder, title.slice(0, folder.length + 2)) >= SAME_WITH_A_SLIP;
}

/** Whether a file names both folders, whichever of the two it has first. */
const namesBoth = (artist: string, song: string, { title, artist: by }: SongNames): boolean =>
  by !== null && ((isBy(artist, by) && isOf(song, title)) || (isBy(artist, title) && isOf(song, by)));

/** A folder's name as it was meant: a system that does not take "/" and ":" in one has "_" for them. */
function readable(name: string): string {
  const text = name.trim();
  if (/^[\p{Lu}\p{N}]{1,3}_[\p{Lu}\p{N}]{1,3}$/u.test(text)) return text.replace("_", "/");
  if (!/\s/u.test(text)) return text.replace(/_+/gu, " ").trim();
  return text.replace(/_(?=\s)/gu, ":").replace(/(?<=\S)_(?=\S)/gu, "/");
}

/** Which folder from the top is the artist, with the song in the next one; `undefined` when the files do not bear it out. */
function artistLevel(files: readonly Placed[]): number | undefined {
  const telling = files.filter((f) => f.file.artist !== null);
  const votes = new Map<number, number>();
  for (const { dirs, file } of telling) {
    dirs.forEach((dir, i) => {
      const song = dirs[i + 1];
      if (song !== undefined && namesBoth(dir, song, file)) votes.set(i, (votes.get(i) ?? 0) + 1);
    });
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1]);
  return best !== undefined && best[1] * 2 >= telling.length ? best[0] : undefined;
}

/** What two folders say of a file in them; `undefined` when its own name says that it is something else. */
function namesIn(artist: string, song: string, { title, artist: by }: SongNames, mixed: boolean): FolderNames | undefined {
  const name = readable(artist);
  if (by === null) return isOf(song, title) ? { title: readable(song), artist: name } : mixed ? undefined : { title: null, artist: name };
  if (namesBoth(artist, song, { title, artist: by })) return { title: readable(song), artist: name };
  // "Row Them Home - The Paper Boats", in a folder that is not named after the song.
  if (isBy(artist, title)) return { title: by, artist: name };
  if (isBy(artist, by)) return { title: alike(artist, by) ? null : title, artist: name };
  // "Row Them Home - Solos" in "Solos": both are of the song.
  return isOf(song, title) ? { title: `${by} - ${title}`, artist: name } : undefined;
}

/** The names that the folders give, by the path of the file. A file without any is left out. What was dropped side by side is looked at one by one. */
export function namesFromFolders(paths: readonly string[]): ReadonlyMap<string, FolderNames> {
  const tops = new Map<string, Placed[]>();
  for (const path of paths) {
    const dirs = path.split("/");
    const file = namesInFile(dirs.pop() ?? "");
    const [top] = dirs;
    if (top === undefined) continue;
    const there = tops.get(top) ?? [];
    tops.set(top, there);
    there.push({ path, dirs, file });
  }
  const found = new Map<string, FolderNames>();
  for (const files of tops.values()) {
    const level = artistLevel(files);
    if (level === undefined) continue;
    const pairOf = (f: Placed): readonly [string, string] | undefined => {
      const [artist, song] = f.dirs.slice(level, level + 2);
      return artist === undefined || song === undefined ? undefined : [artist, song];
    };
    /** Folders with a file that names someone else and something else: "Collections/Campfire" is no artist with a song. */
    const mixed = new Set(files.flatMap((f) => {
      const pair = pairOf(f);
      return pair !== undefined && f.file.artist !== null && namesIn(...pair, f.file, true) === undefined ? [pair.join("/")] : [];
    }));
    for (const f of files) {
      const pair = pairOf(f);
      const names = pair && namesIn(...pair, f.file, mixed.has(pair.join("/")));
      if (names !== undefined) found.set(f.path, names);
    }
  }
  return found;
}
