import type { NoteName } from "@gt/contracts";
import { useId, useRef, type CSSProperties, type ReactNode } from "react";
import { Select, Tick } from "../design";
import { DIAL_CELL, DIAL_RADIUS, dialFit, dialSpots } from "./dial";
import { useRoom } from "./useRoom";

export interface NoteDialProps {
  /** Twelve notes, the first at the top, each next one clockwise: the circle of fifths when they are a fifth apart. */
  notes: readonly { note: NoteName; label: string }[];
  /** The chosen note; the first of `notes` when left out. */
  value: NoteName | undefined;
  onChange(note: NoteName): void;
  /** Name of the group of notes. */
  label: string;
}

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/**
 * Picks a note on a ring of twelve, or from an ordinary list beside it, and
 * writes the chosen note large in the middle. Both are real form controls: the
 * dial is twelve radio buttons, which the arrow keys step round one at a time.
 */
export function NoteDial({ notes, value, onChange, label }: NoteDialProps): ReactNode {
  const name = useId();
  const chosen = notes.find((n) => value !== undefined && sameNote(n.note, value)) ?? notes[0];
  const pick = useRef<HTMLDivElement>(null);
  // The ring takes the room it has, down to cells of 44 pixels; where that is not enough there is the list.
  const room = useRoom(pick, 2 * (DIAL_RADIUS + DIAL_CELL / 2));
  const fit = dialFit(room);
  const cell = fit?.cell ?? DIAL_CELL;
  const extent = fit === null ? 0 : 2 * fit.radius + cell;
  const spots = fit === null ? [] : dialSpots(notes, fit.radius);
  return (
    <div className="op-dial-pick" ref={pick}>
      {fit === null ? null : (
        <div role="radiogroup" aria-label={label} className="op-dial" style={{ width: extent, height: extent, "--op-dial-middle": `${Math.round(fit.radius * 0.7)}px` } as CSSProperties}>
          <span data-part="dial-middle" aria-hidden="true" className="op-dial-middle">
            {chosen?.label}
          </span>
          {spots.map(({ item, x, y }) => (
            <label key={item.label} data-dial="" data-control="choice" className="op-dial-note" style={{ left: extent / 2 + x - cell / 2, top: extent / 2 + y - cell / 2, width: cell, height: cell } satisfies CSSProperties}>
              <input type="radio" name={name} value={item.label} checked={item === chosen} onChange={() => onChange(item.note)} />
              <span>{item.label}</span>
              <Tick />
            </label>
          ))}
        </div>
      )}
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
