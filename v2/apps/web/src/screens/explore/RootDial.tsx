import type { NoteName } from "@gt/contracts";
import type { ReactNode } from "react";

export interface RootDialProps {
  /** Twelve notes a semitone apart, from the key's own note. */
  roots: readonly { note: NoteName; label: string }[];
  /** The chosen note; the first of `roots` when left out. */
  value: NoteName | undefined;
  onChange(note: NoteName): void;
  /** Name of the group of notes. */
  label: string;
}

/**
 * Picks a note on the circle of fifths, or from an ordinary list beside it.
 * Both are real form controls: the dial is twelve radio buttons.
 */
export function RootDial(_props: RootDialProps): ReactNode {
  return null;
}
