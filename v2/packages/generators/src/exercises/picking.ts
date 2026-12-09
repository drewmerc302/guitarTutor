import type { PickSequenceOptions, PickStroke } from "@gt/contracts";

/** The part of a note the pick sequencer needs. */
export interface PickNote {
  string: number;
}

const flip = (s: PickStroke): PickStroke => (s === "down" ? "up" : "down");

/**
 * One pick stroke per note.
 *
 * - `alternate`: strictly down-up-down-up from `opts.start` (default down),
 *   whatever the strings and beats do.
 * - `economy`: a note on a different string than the one before takes the
 *   stroke that travels toward it: down when the string number falls (toward
 *   the thin strings, so a rising one-per-string arpeggio is a down sweep), up
 *   when it rises. On the same string the stroke alternates, except that at a
 *   note listed in `opts.beatStarts` it resets to `opts.start`, which keeps the
 *   beat on the starting stroke.
 *
 * Pure; returns a new array of the same length as `notes`.
 * @public
 */
export function pickSequence(notes: readonly PickNote[], opts: PickSequenceOptions): PickStroke[] {
  const start = opts.start ?? "down";
  const beats = new Set(opts.beatStarts ?? []);
  const out: PickStroke[] = [];
  notes.forEach((note, i) => {
    const prev = out[i - 1];
    const before = notes[i - 1];
    if (prev === undefined || before === undefined) {
      out.push(start);
    } else if (opts.picking === "economy" && note.string !== before.string) {
      out.push(note.string < before.string ? "down" : "up");
    } else if (opts.picking === "economy" && beats.has(i)) {
      out.push(start);
    } else {
      out.push(flip(prev));
    }
  });
  return out;
}
