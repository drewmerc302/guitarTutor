import type { ReactNode } from "react";

export interface ImportPanelProps {
  /** "File 2 of 5" while several files are taken one after another; `null` for one. */
  place: string | null;
  /** Bytes of the file being read, when the page handed it over. */
  size: number | null;
  /** Files still to come after this one. */
  waiting: number;
  /** Forgets the files that have not started. */
  onCancelRest(): void;
  /** Files chosen in place of the one that failed. */
  onFiles(files: readonly File[]): void;
}

/** The file being added: what it is, which track to play, what to trust, and Add or Cancel. */
export function ImportPanel(_props: ImportPanelProps): ReactNode {
  return null;
}
