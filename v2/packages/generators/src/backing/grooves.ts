import type { DrumStep, Groove, TimeSignature } from "@gt/contracts";

/** Build a frozen groove. Steps: 0 none, 1 hit, 2 accent. */
function groove(
  id: string,
  name: string,
  meter: TimeSignature,
  slotsPerBeat: 2 | 3 | 4,
  swing: number,
  kick: DrumStep[],
  snare: DrumStep[],
  hat: DrumStep[],
): Groove {
  return Object.freeze({
    id,
    name,
    meter: Object.freeze([meter[0], meter[1]]) as unknown as TimeSignature,
    slotsPerBeat,
    swing,
    kick: Object.freeze(kick) as DrumStep[],
    snare: Object.freeze(snare) as DrumStep[],
    hat: Object.freeze(hat) as DrumStep[],
  });
}

/**
 * The ten v1 grooves, original data written for this project: six in 4/4,
 * two in 3/4 and two in 6/8. Every grid has one step per slot of a bar
 * (`slotsPerBeat` times the beats per bar; a 6/8 beat is a dotted quarter).
 * Objects and grids are frozen.
 * @public
 */
export const GROOVES: readonly Groove[] = Object.freeze([
  // 4/4, eight slots (eighth notes): beats at slots 0, 2, 4, 6.
  groove("rock", "Rock", [4, 4], 2, 50, [2, 0, 0, 0, 1, 1, 0, 0], [0, 0, 2, 0, 0, 0, 2, 0], [2, 1, 1, 1, 2, 1, 1, 1]),
  groove("half-time", "Half-time", [4, 4], 2, 50, [2, 0, 0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 2, 0, 0, 0], [2, 1, 1, 1, 1, 1, 1, 1]),
  groove("shuffle", "Shuffle", [4, 4], 2, 66.7, [2, 0, 0, 0, 1, 0, 0, 0], [0, 0, 2, 0, 0, 0, 2, 0], [2, 0, 1, 1, 2, 0, 1, 1]),
  // 4/4, sixteen slots (sixteenth notes): beats at slots 0, 4, 8, 12.
  groove(
    "sixteenth-funk",
    "Sixteenth funk",
    [4, 4],
    4,
    50,
    [2, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0],
    [0, 0, 0, 0, 2, 0, 0, 1, 0, 1, 0, 0, 2, 0, 1, 0],
    [2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1],
  ),
  groove("four-on-the-floor", "Four on the floor", [4, 4], 2, 50, [2, 0, 1, 0, 1, 0, 1, 0], [0, 0, 0, 0, 2, 0, 0, 0], [0, 1, 0, 1, 0, 1, 0, 1]),
  groove("soft", "Soft", [4, 4], 2, 50, [1, 0, 0, 0, 1, 0, 0, 0], [0, 0, 1, 0, 0, 0, 1, 0], [1, 0, 1, 0, 1, 0, 1, 0]),
  // 3/4, six slots (eighth notes): beats at slots 0, 2, 4.
  groove("waltz", "Waltz", [3, 4], 2, 50, [2, 0, 0, 0, 0, 0], [0, 0, 2, 0, 2, 0], [2, 1, 1, 1, 1, 1]),
  groove("waltz-swing", "Swung waltz", [3, 4], 2, 66.7, [2, 0, 0, 0, 1, 0], [0, 0, 0, 0, 2, 0], [2, 0, 1, 1, 1, 1]),
  // 6/8, six slots (triplet eighths); two dotted-quarter beats at slots 0 and 3. Swing is ignored.
  groove("six-eight-rock", "Six-eight rock", [6, 8], 3, 50, [2, 0, 0, 0, 0, 1], [0, 0, 0, 2, 0, 0], [2, 1, 1, 2, 1, 1]),
  groove("six-eight-ballad", "Six-eight ballad", [6, 8], 3, 50, [2, 0, 1, 0, 0, 0], [0, 0, 0, 1, 0, 0], [1, 0, 1, 1, 0, 1]),
]);
