import type { NoteName } from "@gt/contracts";
import { useId, type CSSProperties, type ReactNode } from "react";
import { Select } from "../../design";
import { DIAL_RADIUS, dialSpots, fifths } from "../../parts/dial";

export interface RootDialProps {
  /** Twelve notes a semitone apart, from the key's own note. */
  roots: readonly { note: NoteName; label: string }[];
  /** The chosen note; the first of `roots` when left out. */
  value: NoteName | undefined;
  onChange(note: NoteName): void;
  /** Name of the group of notes. */
  label: string;
}

/** A target of the dial: a note is 48 pixels square, which clears 44 and leaves the corners of neighbours, 51 pixels apart across and down, apart. */
const CELL = 48;

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/**
 * Picks a note on the circle of fifths, or from an ordinary list beside it.
 * Both are real form controls: the dial is twelve radio buttons, which the
 * arrow keys step round a fifth at a time.
 */
export function RootDial({ roots, value, onChange, label }: RootDialProps): ReactNode {
  const name = useId();
  const chosen = roots.find((r) => value !== undefined && sameNote(r.note, value)) ?? roots[0];
  const extent = 2 * (DIAL_RADIUS + CELL / 2);
  const spots = dialSpots(fifths(roots), DIAL_RADIUS);
  return (
    <div className="explore-dial-pick">
      <div role="radiogroup" aria-label={label} className="explore-dial" style={{ width: extent, height: extent }}>
        {spots.map(({ item, x, y }) => (
          <label key={item.label} data-dial="" className="explore-dial-note" style={{ left: extent / 2 + x - CELL / 2, top: extent / 2 + y - CELL / 2, width: CELL, height: CELL } satisfies CSSProperties}>
            <input type="radio" name={name} value={item.label} checked={item === chosen} onChange={() => onChange(item.note)} />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      <Select label={`${label}, from a list`} options={roots.map((r) => ({ value: r.label, label: r.label }))} value={chosen?.label ?? ""} onChange={(l) => {
        const to = roots.find((r) => r.label === l);
        if (to !== undefined) onChange(to.note);
      }} />
    </div>
  );
}
