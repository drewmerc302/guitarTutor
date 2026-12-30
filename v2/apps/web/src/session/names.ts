/** What a song is called and who it is by, from what its file says and what the file is called. */

export interface SongNames {
  readonly title: string;
  readonly artist: string | null;
}

/** What sites add to the name of a file to say what is in it, and the number a browser gives a second copy of it. */
const KIND_OF_FILE = /\s+[-\u2013\u2014]\s+(guitar[ -]?pro|official|chords?|tabs?|chords? (and|&) lyrics)(\s*\(\d+\))?$/iu;
const BETWEEN = /\s+[-\u2013\u2014]\s+/u;

const saysSomething = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
/** Not the line that says how fast a note goes, "= 120", which a reader can take for the title of a sheet. */
const isTitle = (text: string): boolean => saysSomething(text) && !/^[^\p{L}\p{N}]*=/u.test(text);
/** Nor the address of the site the file is from. */
const isArtist = (text: string): boolean => isTitle(text) && !/\bwww\.|https?:|\.(com|net|org)\b/iu.test(text);

/** The letters and numbers of a name alone, small and without accents. */
export const plain = (text: string): string => text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Whether two names are one, but for how they are written and what one of them adds: "Would?" and "Would", "Black" and "Black (live)". */
export function alike(a: string, b: string): boolean {
  const [x, y] = [plain(a), plain(b)];
  if (x === y) return x !== "";
  return Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x));
}

/** The name of a file without its ending, as it is written. */
export const stemOf = (fileName: string): string => fileName.replace(/\.[^.]+$/u, "");

/** "Artist - Title - guitar-pro.gp5" as its two names. Without a dash between two names it is all title. */
export function namesInFile(fileName: string): SongNames {
  const stem = stemOf(fileName);
  const spaced = (/\s/u.test(stem) ? stem : stem.replace(/_/gu, " ")).trim();
  const bare = spaced.replace(KIND_OF_FILE, "").trim();
  const parts = bare.split(BETWEEN).map((p) => p.trim()).filter(saysSomething);
  // The number of a song on its record is not who it is by.
  if (parts.length > 1 && /^\d{1,2}$/u.test(parts[0] ?? "")) parts.shift();
  const [first, ...rest] = parts;
  if (first === undefined) return { title: spaced === "" ? stem : spaced, artist: null };
  return rest.length === 0 ? { title: first, artist: null } : { title: rest.join(" - "), artist: first };
}

/** What the name of a file has beside a name that is known, whichever of the two comes first there; `null` when it is not in it. */
function besideIn(file: SongNames, known: string, is: keyof SongNames): string | null {
  if (file.artist === null) return null;
  const [usual, other] = is === "title" ? [file.title, file.artist] : [file.artist, file.title];
  if (alike(known, usual)) return other;
  return alike(known, other) ? usual : null;
}

/**
 * The names of a song. What the file itself says comes first; what it leaves out, or says with something that is no name, is taken
 * from the name of the file. A title that is only the name of the file is none.
 */
export function namesOf(fileName: string, own: { readonly title?: string | undefined; readonly artist?: string | null | undefined }): SongNames {
  const file = namesInFile(fileName);
  const title = own.title !== undefined && isTitle(own.title) && own.title.trim() !== stemOf(fileName).trim() ? own.title.trim() : null;
  const artist = typeof own.artist === "string" && isArtist(own.artist) ? own.artist.trim() : null;
  if (title !== null && artist !== null) return { title, artist };
  if (title === null && artist === null) return file;
  const beside = title === null ? besideIn(file, artist ?? "", "artist") : besideIn(file, title, "title");
  if (title !== null) return { title, artist: beside };
  return { title: beside ?? (file.artist === null ? file.title : `${file.artist} - ${file.title}`), artist };
}
