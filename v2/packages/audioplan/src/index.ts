/**
 * Pure audio plans (02 section 7, 03 section 9): timelines and generator
 * plans turned into timed audio events in half-open windows, with the pitch
 * automation the neck shows. No Web Audio here; the sink renders the data.
 */

export { planWindow } from "./plan.js";
export { guitarEvents, velocityOf } from "./guitar.js";
export type { PlanOptions } from "./guitar.js";
export { bandEvents } from "./band.js";
export { clickEvents, metronomeDrumEvents } from "./clicks.js";
export { bassEvents, compingEvents, drumEvents } from "./backing.js";
export { CHUCK_MAX_SECONDS, COMPING_SPREAD_SECONDS, DEAD_MAX_SECONDS, VIBRATO_DEPTH_SEMITONES, VIBRATO_RATE_HZ } from "./constants.js";
