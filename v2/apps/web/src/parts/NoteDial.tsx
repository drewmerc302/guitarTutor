import type { NoteName } from "@gt/contracts";
import type { ReactNode } from "react";

export interface NoteDialProps {
  /** Twelve notes, the first at the top, each next one clockwise: the circle of fifths when they are a fifth apart. */
  notes: readonly { note: NoteName; label: string }[];
  /** The chosen note; the first of `notes` when left out. */
  value: NoteName | undefined;
  onChange(note: NoteName): void;
  /** Name of the group of notes. */
  label: string;
}

/** Picks a note on a ring of twelve, or from an ordinary list beside it. */
export function NoteDial(_props: NoteDialProps): ReactNode {
  return null;
}
