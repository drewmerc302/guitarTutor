import type {
  Accidental,
  AccentRule,
  BendDepiction,
  CameraPolicy,
  ChordQualityId,
  ColorBy,
  DegreesRelativeTo,
  ExerciseDirection,
  ExercisePattern,
  ExerciseRhythm,
  Handedness,
  KeyMode,
  LabelMode,
  Letter,
  LensPositionSystem,
  Lookahead,
  Orientation,
  PickingStyle,
  ScaleId,
} from "@gt/contracts";

/**
 * Closed vocabularies shared by the URL codec and the profile validator.
 * Order is part of the v1 URL format: the codec writes list indices, so new
 * members may only be appended and existing ones never reordered. Every table
 * is a literal list, never built from another table, so growth in one cannot
 * shift indices in another; test/codec.test.ts pins each table's contents.
 */

/** Most base-36 characters an index may take in a URL; shared by encoder and decoder. */
export const MAX_INDEX_CHARS = 2;

export const LETTERS: readonly Letter[] = ["A", "B", "C", "D", "E", "F", "G"];
export const ACCIDENTALS: readonly Accidental[] = [-2, -1, 0, 1, 2];

export const KEY_MODES: readonly KeyMode[] = [
  "ionian",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "aeolian",
  "locrian",
  "melodic-minor",
  "dorian-b2",
  "lydian-augmented",
  "lydian-dominant",
  "mixolydian-b6",
  "locrian-natural-2",
  "altered",
  "harmonic-minor",
  "locrian-natural-6",
  "ionian-augmented",
  "dorian-sharp-4",
  "phrygian-dominant",
  "lydian-sharp-2",
  "ultralocrian",
  "harmonic-major",
  "dorian-b5",
  "phrygian-b4",
  "lydian-b3",
  "mixolydian-b2",
  "lydian-augmented-sharp-2",
  "locrian-bb7",
  "double-harmonic",
  "hungarian-minor",
];

export const SCALES: readonly ScaleId[] = [
  "ionian",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "aeolian",
  "locrian",
  "melodic-minor",
  "dorian-b2",
  "lydian-augmented",
  "lydian-dominant",
  "mixolydian-b6",
  "locrian-natural-2",
  "altered",
  "harmonic-minor",
  "locrian-natural-6",
  "ionian-augmented",
  "dorian-sharp-4",
  "phrygian-dominant",
  "lydian-sharp-2",
  "ultralocrian",
  "harmonic-major",
  "dorian-b5",
  "phrygian-b4",
  "lydian-b3",
  "mixolydian-b2",
  "lydian-augmented-sharp-2",
  "locrian-bb7",
  "double-harmonic",
  "hungarian-minor",
  "major-pentatonic",
  "minor-pentatonic",
  "major-blues",
  "minor-blues",
  "whole-tone",
  "diminished-half-whole",
  "diminished-whole-half",
  "augmented",
  "hirajoshi",
  "in-sen",
  "bebop-dominant",
];

export const QUALITIES: readonly ChordQualityId[] = [
  "maj",
  "m",
  "dim",
  "aug",
  "sus2",
  "sus4",
  "5",
  "6",
  "m6",
  "6/9",
  "7",
  "maj7",
  "m7",
  "m7b5",
  "dim7",
  "mMaj7",
  "9",
  "maj9",
  "m9",
  "11",
  "m11",
  "13",
  "add9",
  "madd9",
  "7sus4",
  "7b9",
  "7#9",
  "7#11",
  "7b13",
  "7alt",
];

export const POSITION_SYSTEMS: readonly LensPositionSystem[] = ["caged", "3nps", "box", "window", "diagonal", "blues"];
export const DEGREES_RELATIVE: readonly DegreesRelativeTo[] = ["key", "chord"];
export const LABELS: readonly LabelMode[] = ["degree", "note", "finger", "none"];
export const COLOR_BYS: readonly ColorBy[] = ["role", "finger", "inversion", "shape"];

export const PATTERNS: readonly ExercisePattern[] = [
  "straight",
  "double-pick",
  "groups-of-3",
  "groups-of-4",
  "groups-of-5",
  "groups-of-6",
  "thirds",
  "fourths",
  "diatonic-triads",
  "string-skip",
  "one-per-string",
  "spider",
];
export const RHYTHMS: readonly ExerciseRhythm[] = [
  "eighths",
  "triplets",
  "sixteenths",
  "quintuplets",
  "sextuplets",
  "quarters",
];
export const DIRECTIONS: readonly ExerciseDirection[] = ["up", "down", "up-down"];
export const ACCENTS: readonly AccentRule[] = [
  "beat",
  "group-start",
  "string-change",
  "backbeat",
  "chord-tones",
  "none",
];
export const PICKINGS: readonly PickingStyle[] = ["alternate", "economy"];

export const LOOKAHEADS: readonly Lookahead[] = ["off", "next", "bar"];
export const CAMERAS: readonly CameraPolicy[] = ["follow", "full"];
export const DEPICTIONS: readonly BendDepiction[] = ["across", "along"];
export const ORIENTATIONS: readonly Orientation[] = ["horizontal", "vertical"];
export const HANDEDNESS: readonly Handedness[] = ["right", "left"];

/** Fewest and most strings a tuning may have. */
export const MIN_STRINGS = 4;
export const MAX_STRINGS = 12;
/** Highest fret and capo position accepted. */
export const MAX_FRET = 24;
/** Most hidden degrees a lens may carry; each is 0 to 11. */
export const MAX_HIDDEN_DEGREES = 24;
/** Longest accepted position id. */
export const MAX_ID_CHARS = 64;
/** Longest accepted strum pattern text. */
export const MAX_STRUM_CHARS = 128;

/** Returns the list member equal to `value`, or `undefined`; never trusts `value`'s type. */
export function member<T extends string | number>(
  list: readonly T[],
  value: unknown,
): T | undefined {
  return list.find((x) => x === value);
}
