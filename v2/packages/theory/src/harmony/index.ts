/**
 * Harmony (03 section 1.4): key detection, chord-scale choices, progression
 * presets, transposition and the capo chart. `nextChordSuggestions` is v1.x
 * and not implemented here.
 */
export { detectKey } from "./detect-key.js";
export { scalesForChord } from "./scales-for-chord.js";
export { PROGRESSION_PRESETS, resolvePreset } from "./presets.js";
export { OPEN_SHAPES, capoChart, transposeProgression } from "./transpose.js";
