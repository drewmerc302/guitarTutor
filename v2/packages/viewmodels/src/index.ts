/**
 * View-models (03 section 10): one pure builder per view-model of 02 section
 * 8. Each turns engine output (frames, timelines, transport state) into pixel-free
 * geometry in the unit box and ready-made labels, so a renderer draws without
 * musical logic. Outputs are deep-frozen and inputs are never mutated.
 * @packageDocumentation
 */

export { neckVM } from "./neck.js";
export { markerVMs, stringVMs } from "./markers.js";
export type { MarkerContext } from "./markers.js";
export { bendAmountText, tabRibbonVM } from "./ribbon.js";
export { chordDiagramVM, nowNextVM } from "./chord.js";
export { METRIC_CLOCK_MIN_CONFIDENCE, metronomeVM, strumGridVM, transportVM } from "./transport.js";
export {
  bendGaugeVM,
  contextVM,
  exerciseVM,
  importVM,
  lensDetailVM,
  lensPickerVM,
  libraryVM,
  nowPlayingVM,
  positionVM,
  practiceLogVM,
  progressionVM,
} from "./screens.js";
export type { ImportState } from "./screens.js";
export {
  BEND_ACROSS_MAX,
  BEND_ACROSS_PER_SEMITONE,
  BEND_ALONG_PER_SEMITONE,
  BEND_FLIP_AFTER_STRING,
  OPEN_COLUMN_WIDTH,
  PROPORTIONAL_FROM_FRETS,
  VIBRATO_DEPTH_SCALE,
} from "./constants.js";
