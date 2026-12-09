/**
 * The canonical Score: validation, repeat unrolling, transposition, bar slicing, track instrument
 * lookup and building a score from generator events (03 section 3).
 * @packageDocumentation
 */

export { validate } from "./validate.js";
export { unroll } from "./unroll.js";
export { transpose } from "./transpose.js";
export { sliceBars } from "./slice.js";
export { trackInstrument } from "./instrument.js";
export { scoreFromEvents } from "./events.js";
