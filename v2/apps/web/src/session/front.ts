/** What the front page shows of the Library: kept on this device, so that the page stands as it was from its first frame, before the Library is read. */

import type { LibraryFront, LibraryRow } from "./types";

type Mark = LibraryFront["songs"][number];

const objectIn = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

function marksIn(v: unknown): readonly Mark[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const { id, title, source, stoppedAt } = objectIn(x);
    if (typeof id !== "string" || typeof title !== "string" || typeof source !== "string") return [];
    return [{ id, title, source, ...(typeof stoppedAt === "number" ? { stoppedAt } : {}) }];
  });
}

/** A kept text as what it was; what makes no sense is an empty Library. */
export function frontIn(text: string | null): LibraryFront {
  let v: unknown = null;
  try {
    v = JSON.parse(text ?? "null");
  } catch {
    // Nothing is known of the last visit.
  }
  const { songs, saved, savedCount } = objectIn(v);
  return { songs: marksIn(songs), saved: marksIn(saved), savedCount: typeof savedCount === "number" ? savedCount : 0 };
}

const mark = ({ id, title, source, stoppedAt }: LibraryRow): Mark => ({ id, title, source, ...(stoppedAt === undefined ? {} : { stoppedAt }) });

export const frontOf = (songs: readonly LibraryRow[], saved: readonly LibraryRow[], savedCount: number): LibraryFront => ({ songs: songs.map(mark), saved: saved.map(mark), savedCount });
