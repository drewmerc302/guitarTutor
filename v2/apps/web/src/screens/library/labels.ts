import type { LibraryRow } from "../../session";

/** What the buttons of one row are called. */
export interface RowLabel {
  /** The item in the names of its Rename, Export, Delete and Undo buttons: the title, and more only where two items would sound the same. */
  name: string;
  /** The item in the name of its open button: the title and the artist. */
  open: string;
}

/**
 * Names for every row of `rows`, safe to show. Two items with the same title are told
 * apart by artist, then by what they came from, then by place among the same ones.
 */
export function rowLabels(_rows: readonly LibraryRow[]): Map<string, RowLabel> {
  throw new Error("not built yet");
}
