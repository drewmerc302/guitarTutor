import type { NoteName } from "@gt/contracts";
import { useId, type CSSProperties, type ReactNode } from "react";
import { Select } from "../design";
import { DIAL_RADIUS, dialSpots } from "./dial";

export interface NoteDialProps {
  /** Twelve notes, the first at the top, each next one clockwise: the circle of fifths when they are a fifth apart. */
  notes: readonly { note: NoteName; label: string }[];
  /** The chosen note; the first of `notes` when left out. */
  value: NoteName | undefined;
  onChange(note: NoteName): void;
  /** Name of the group of notes. */
  label: string;
}

/** A target of the dial: a note is 48 pixels square, which clears 44 and leaves the corners of neighbours, 51 pixels apart across and down, apart. */
const CELL = 48;

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/**
 * Picks a note on a ring of twelve, or from an ordinary list beside it, and
 * writes the chosen note large in the middle. Both are real form controls: the
 * dial is twelve radio buttons, which the arrow keys step round one at a time.
 */
export function NoteDial({ notes, value, onChange, label }: NoteDialProps): ReactNode {
  const name = useId();
  const chosen = notes.find((n) => value !== undefined && sameNote(n.note, value)) ?? notes[0];
  const extent = 2 * (DIAL_RADIUS + CELL / 2);
  const spots = dialSpots(notes, DIAL_RADIUS);
  return (
    <div className="op-dial-pick">
      <div role="radiogroup" aria-label={label} className="op-dial" style={{ width: extent, height: extent }}>
        <span data-part="dial-middle" aria-hidden="true" className="op-dial-middle">
          {chosen?.label}
        </span>
        {spots.map(({ item, x, y }) => (
          <label key={item.label} data-dial="" className="op-dial-note" style={{ left: extent / 2 + x - CELL / 2, top: extent / 2 + y - CELL / 2, width: CELL, height: CELL } satisfies CSSProperties}>
            <input type="radio" name={name} value={item.label} checked={item === chosen} onChange={() => onChange(item.note)} />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      <Select
        label={`${label}, from a list`}
        options={notes.map((n) => ({ value: n.label, label: n.label }))}
        value={chosen?.label ?? ""}
        onChange={(l) => {
          const to = notes.find((n) => n.label === l);
          if (to !== undefined) onChange(to.note);
        }}
      />
    </div>
  );
}
