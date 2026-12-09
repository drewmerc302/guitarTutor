import type { Key, Result, Score, SliceFailure } from "@gt/contracts";
import { clone } from "./common.js";

/**
 * Keep source bars `from` to `to`, both inclusive and 0-based, as a new score of its own. The
 * input is never changed.
 *
 * - A tie whose origin lies before `from` is trimmed: the note stays, as a fresh attack with no
 *   `tieFrom`. A tie whose origin is inside the slice is kept, and its `NoteRef.bar` is
 *   renumbered to the slice.
 * - The first sliced bar starts with the tempo and key in force there (a tempo change at tick 0 is
 *   added, and the key set, when an earlier bar supplied them), so the slice stands alone.
 * - Repeat marks, sections and time signatures of the kept bars are unchanged.
 *
 * Fails with `bar-out-of-range` when a bound is not an integer, `from` is negative, `to` is before
 * `from` or `to` is past the last bar.
 * @public
 */
export function sliceBars(score: Score, from: number, to: number): Result<Score, SliceFailure> {
  const n = score.masterBars.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= n) {
    return {
      ok: false,
      reason: "bar-out-of-range",
      message: `bars ${from} to ${to} are not inside 0 to ${n - 1}`,
    };
  }
  let bpm: number | undefined;
  let key: Key | undefined;
  for (let i = 0; i < from; i++) {
    const mb = score.masterBars[i];
    if (mb === undefined) continue;
    for (const t of mb.tempoChanges) bpm = t.bpm;
    if (mb.key !== undefined) key = mb.key;
  }

  const out = clone(score);
  out.masterBars = out.masterBars.slice(from, to + 1);
  const first = out.masterBars[0];
  if (first !== undefined) {
    if (bpm !== undefined && !first.tempoChanges.some((t) => t.tick === 0)) {
      first.tempoChanges.unshift({ tick: 0, bpm });
    }
    if (key !== undefined && first.key === undefined) first.key = clone(key);
  }
  for (const track of out.tracks) {
    track.bars = track.bars.slice(from, to + 1);
    for (const bar of track.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice) {
          for (const note of beat.notes) {
            const ref = note.tieFrom;
            if (ref === undefined) continue;
            if (ref.bar < from || ref.bar > to) delete note.tieFrom;
            else ref.bar -= from;
          }
        }
      }
    }
  }
  return { ok: true, value: out };
}
