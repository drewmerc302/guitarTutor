import type { ReactNode } from "react";
import { Button } from "../../design";
import { fileKey, songKey, type LibraryRow } from "../../session";

const files = (n: number): string => `${String(n)} file${n === 1 ? "" : "s"}`;

/** What is said of the files with a broken rhythm, and of how many of them the player has the song in another file too. */
export function brokenWords(songs: readonly LibraryRow[]): string {
  const broken = songs.filter((r) => r.broken === true);
  // By the name of the file too: one of the two may name an artist that the other does not.
  const keys = (r: LibraryRow): string[] => [songKey(r), ...(fileKey(r) === "" ? [] : [`file ${fileKey(r)}`])];
  const whole = new Set(songs.filter((r) => r.broken !== true).flatMap(keys));
  const twice = broken.filter((r) => keys(r).some((k) => whole.has(k))).length;
  const [their, them] = broken.length === 1 ? ["its", "it"] : ["their", "them"];
  const what = `${files(broken.length)} ${broken.length === 1 ? "has" : "have"} a broken rhythm: ${their} bars hold far more notes than fit in them.`;
  if (twice === 0) return what;
  return `${what} ${twice === broken.length ? `You have ${twice === 1 ? "this song" : "all of these songs"} in another file too.` : `You have ${String(twice)} of ${them} in another file too.`}`;
}

/** Over the list, for files that were added before such files were refused: what is wrong with them, and the button that deletes them. */
export function BrokenLine({ songs, onRemove }: { songs: readonly LibraryRow[]; onRemove(ids: readonly string[]): void }): ReactNode {
  const ids = songs.flatMap((r) => (r.broken === true ? [r.id] : []));
  if (ids.length === 0) return null;
  return (
    <div className="lib-silent-line">
      <p>{brokenWords(songs)}</p>
      <Button onClick={() => onRemove(ids)}>{`Delete ${ids.length === 1 ? "this file" : `these ${files(ids.length)}`}`}</Button>
    </div>
  );
}
