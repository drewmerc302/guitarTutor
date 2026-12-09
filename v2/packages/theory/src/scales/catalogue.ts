import type { ChordQualityId, ParentScaleId, ScaleDef, ScaleDegreeNumber, ScaleId } from "@gt/contracts";

/** The four parent scales as interval formulas; every mode is derived from one by rotation. */
const PARENT_INTERVALS: Record<ParentScaleId, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  "melodic-minor": [0, 2, 3, 5, 7, 9, 11],
  "harmonic-minor": [0, 2, 3, 5, 7, 8, 11],
  "harmonic-major": [0, 2, 4, 5, 7, 8, 11],
};

/** Intervals of mode `degree` (1 to 7) of `parent`, by rotation. */
function rotate(parent: ParentScaleId, degree: ScaleDegreeNumber): number[] {
  const base = PARENT_INTERVALS[parent];
  const start = base[degree - 1] as number;
  return base.map((_, j) => ((((base[(degree - 1 + j) % 7] as number) - start) % 12) + 12) % 12);
}

interface Extras {
  name: string;
  aliases?: string[];
  characteristic?: number[];
  mood: string;
  fits: ChordQualityId[];
}

/** Freezes a catalogue entry and its nested arrays/objects so shared data cannot be mutated. */
function freezeDef(def: ScaleDef): ScaleDef {
  Object.freeze(def.aliases);
  Object.freeze(def.intervals);
  if (def.characteristic !== undefined) Object.freeze(def.characteristic);
  Object.freeze(def.fitsChords);
  if (def.parent !== undefined) Object.freeze(def.parent);
  return Object.freeze(def);
}

function mode(
  id: ScaleId,
  parent: ParentScaleId,
  degree: ScaleDegreeNumber,
  x: Extras,
): ScaleDef {
  return freezeDef({
    id,
    name: x.name,
    aliases: x.aliases ?? [],
    intervals: rotate(parent, degree),
    parent: { scale: parent, degree },
    ...(x.characteristic === undefined ? {} : { characteristic: x.characteristic }),
    mood: x.mood,
    fitsChords: x.fits,
  });
}

function plain(id: ScaleId, intervals: number[], x: Extras): ScaleDef {
  return freezeDef({
    id,
    name: x.name,
    aliases: x.aliases ?? [],
    intervals,
    ...(x.characteristic === undefined ? {} : { characteristic: x.characteristic }),
    mood: x.mood,
    fitsChords: x.fits,
  });
}

/**
 * The scale catalogue: 41 entries keyed by id. `satisfies` makes the compiler
 * reject a missing or extra id. Mode intervals are rotations of the parent
 * formulas, never typed in by hand.
 */
export const SCALES = Object.freeze({
  // Major modes
  ionian: mode("ionian", "ionian", 1, {
    name: "Ionian",
    aliases: ["Major"],
    characteristic: [5],
    mood: "bright",
    fits: ["maj", "maj7", "6", "6/9", "add9", "maj9"],
  }),
  dorian: mode("dorian", "ionian", 2, {
    name: "Dorian",
    characteristic: [9],
    mood: "soulful",
    fits: ["m", "m7", "m6", "m9", "m11", "madd9"],
  }),
  phrygian: mode("phrygian", "ionian", 3, {
    name: "Phrygian",
    characteristic: [1],
    mood: "dark",
    fits: ["m", "m7"],
  }),
  lydian: mode("lydian", "ionian", 4, {
    name: "Lydian",
    characteristic: [6],
    mood: "dreamy",
    fits: ["maj", "maj7", "maj9", "6/9"],
  }),
  mixolydian: mode("mixolydian", "ionian", 5, {
    name: "Mixolydian",
    characteristic: [10],
    mood: "bluesy",
    fits: ["maj", "7", "9", "13", "7sus4"],
  }),
  aeolian: mode("aeolian", "ionian", 6, {
    name: "Aeolian",
    aliases: ["Natural minor"],
    characteristic: [8],
    mood: "sombre",
    fits: ["m", "m7", "m9", "m11", "madd9"],
  }),
  locrian: mode("locrian", "ionian", 7, {
    name: "Locrian",
    characteristic: [6],
    mood: "unstable",
    fits: ["dim", "m7b5"],
  }),

  // Melodic minor modes
  "melodic-minor": mode("melodic-minor", "melodic-minor", 1, {
    name: "Melodic minor",
    aliases: ["Jazz minor"],
    characteristic: [9, 11],
    mood: "refined",
    fits: ["m", "mMaj7"],
  }),
  "dorian-b2": mode("dorian-b2", "melodic-minor", 2, {
    name: "Dorian b2",
    aliases: ["Phrygian natural 6"],
    characteristic: [1],
    mood: "brooding",
    fits: ["m7"],
  }),
  "lydian-augmented": mode("lydian-augmented", "melodic-minor", 3, {
    name: "Lydian augmented",
    characteristic: [8],
    mood: "floating",
    fits: ["aug"],
  }),
  "lydian-dominant": mode("lydian-dominant", "melodic-minor", 4, {
    name: "Lydian dominant",
    aliases: ["Overtone scale"],
    characteristic: [6, 10],
    mood: "playful",
    fits: ["7", "9", "7#11", "13"],
  }),
  "mixolydian-b6": mode("mixolydian-b6", "melodic-minor", 5, {
    name: "Mixolydian b6",
    aliases: ["Hindu scale"],
    characteristic: [8],
    mood: "wistful",
    fits: ["7", "7b13"],
  }),
  "locrian-natural-2": mode("locrian-natural-2", "melodic-minor", 6, {
    name: "Locrian natural 2",
    aliases: ["Half-diminished scale"],
    characteristic: [2],
    mood: "hollow",
    fits: ["m7b5", "dim"],
  }),
  altered: mode("altered", "melodic-minor", 7, {
    name: "Altered",
    aliases: ["Super Locrian", "Diminished whole tone"],
    characteristic: [1, 3],
    mood: "tense",
    fits: ["7alt", "7b9", "7#9", "7b13"],
  }),

  // Harmonic minor modes
  "harmonic-minor": mode("harmonic-minor", "harmonic-minor", 1, {
    name: "Harmonic minor",
    characteristic: [11],
    mood: "dramatic",
    fits: ["m", "mMaj7"],
  }),
  "locrian-natural-6": mode("locrian-natural-6", "harmonic-minor", 2, {
    name: "Locrian natural 6",
    characteristic: [9],
    mood: "uneasy",
    fits: ["dim", "m7b5"],
  }),
  "ionian-augmented": mode("ionian-augmented", "harmonic-minor", 3, {
    name: "Ionian augmented",
    aliases: ["Ionian #5"],
    characteristic: [8],
    mood: "shimmering",
    fits: ["aug"],
  }),
  "dorian-sharp-4": mode("dorian-sharp-4", "harmonic-minor", 4, {
    name: "Dorian #4",
    aliases: ["Ukrainian Dorian"],
    characteristic: [6],
    mood: "folkish",
    fits: ["m", "m7", "m6"],
  }),
  "phrygian-dominant": mode("phrygian-dominant", "harmonic-minor", 5, {
    name: "Phrygian dominant",
    aliases: ["Spanish Phrygian", "Freygish"],
    characteristic: [4],
    mood: "fiery",
    fits: ["maj", "7", "7b9", "7b13"],
  }),
  "lydian-sharp-2": mode("lydian-sharp-2", "harmonic-minor", 6, {
    name: "Lydian #2",
    characteristic: [3],
    mood: "exotic",
    fits: ["maj", "maj7"],
  }),
  ultralocrian: mode("ultralocrian", "harmonic-minor", 7, {
    name: "Ultralocrian",
    aliases: ["Altered diminished"],
    characteristic: [9],
    mood: "fractured",
    fits: ["dim", "dim7"],
  }),

  // Harmonic major modes
  "harmonic-major": mode("harmonic-major", "harmonic-major", 1, {
    name: "Harmonic major",
    characteristic: [8],
    mood: "bittersweet",
    fits: ["maj", "maj7"],
  }),
  "dorian-b5": mode("dorian-b5", "harmonic-major", 2, {
    name: "Dorian b5",
    characteristic: [6],
    mood: "ominous",
    fits: ["m7b5"],
  }),
  "phrygian-b4": mode("phrygian-b4", "harmonic-major", 3, {
    name: "Phrygian b4",
    characteristic: [4],
    mood: "gritty",
    fits: ["7b9", "7b13"],
  }),
  "lydian-b3": mode("lydian-b3", "harmonic-major", 4, {
    name: "Lydian b3",
    aliases: ["Lydian diminished"],
    characteristic: [3],
    mood: "melancholy",
    fits: ["m", "mMaj7"],
  }),
  "mixolydian-b2": mode("mixolydian-b2", "harmonic-major", 5, {
    name: "Mixolydian b2",
    characteristic: [1],
    mood: "smoky",
    fits: ["7", "7b9", "7sus4"],
  }),
  "lydian-augmented-sharp-2": mode("lydian-augmented-sharp-2", "harmonic-major", 6, {
    name: "Lydian augmented #2",
    characteristic: [3],
    mood: "otherworldly",
    fits: ["aug"],
  }),
  "locrian-bb7": mode("locrian-bb7", "harmonic-major", 7, {
    name: "Locrian bb7",
    characteristic: [9],
    mood: "volatile",
    fits: ["dim7", "dim"],
  }),

  // Pentatonic and blues
  "major-pentatonic": plain("major-pentatonic", [0, 2, 4, 7, 9], {
    name: "Major pentatonic",
    mood: "sunny",
    fits: ["maj", "6", "add9", "6/9"],
  }),
  "minor-pentatonic": plain("minor-pentatonic", [0, 3, 5, 7, 10], {
    name: "Minor pentatonic",
    mood: "raw",
    fits: ["m", "m7", "5", "7"],
  }),
  "major-blues": plain("major-blues", [0, 2, 3, 4, 7, 9], {
    name: "Major blues",
    characteristic: [3],
    mood: "easygoing",
    fits: ["maj", "7", "6"],
  }),
  "minor-blues": plain("minor-blues", [0, 3, 5, 6, 7, 10], {
    name: "Minor blues",
    characteristic: [6],
    mood: "gritty",
    fits: ["m", "m7", "7", "5", "7#9"],
  }),

  // Symmetric
  "whole-tone": plain("whole-tone", [0, 2, 4, 6, 8, 10], {
    name: "Whole tone",
    characteristic: [6, 8],
    mood: "weightless",
    fits: ["aug", "7b13"],
  }),
  "diminished-half-whole": plain("diminished-half-whole", [0, 1, 3, 4, 6, 7, 9, 10], {
    name: "Diminished (half-whole)",
    aliases: ["Dominant diminished"],
    mood: "restless",
    fits: ["7", "7b9", "7#9", "7#11"],
  }),
  "diminished-whole-half": plain("diminished-whole-half", [0, 2, 3, 5, 6, 8, 9, 11], {
    name: "Diminished (whole-half)",
    aliases: ["Octatonic"],
    mood: "suspenseful",
    fits: ["dim", "dim7"],
  }),
  augmented: plain("augmented", [0, 3, 4, 7, 8, 11], {
    name: "Augmented",
    aliases: ["Hexatonic"],
    mood: "ethereal",
    fits: ["aug", "maj7"],
  }),

  // Exotic
  "double-harmonic": plain("double-harmonic", [0, 1, 4, 5, 7, 8, 11], {
    name: "Double harmonic",
    aliases: ["Byzantine", "Arabic"],
    characteristic: [1, 8],
    mood: "ornate",
    fits: ["maj", "maj7"],
  }),
  "hungarian-minor": plain("hungarian-minor", [0, 2, 3, 6, 7, 8, 11], {
    name: "Hungarian minor",
    aliases: ["Gypsy minor"],
    characteristic: [6, 11],
    mood: "stormy",
    fits: ["m", "mMaj7"],
  }),
  hirajoshi: plain("hirajoshi", [0, 2, 3, 7, 8], {
    name: "Hirajoshi",
    mood: "serene",
    fits: ["m", "madd9"],
  }),
  "in-sen": plain("in-sen", [0, 1, 5, 7, 10], {
    name: "In-sen",
    characteristic: [1],
    mood: "austere",
    fits: ["7sus4", "sus4", "5"],
  }),
  "bebop-dominant": plain("bebop-dominant", [0, 2, 4, 5, 7, 9, 10, 11], {
    name: "Bebop dominant",
    aliases: ["Dominant bebop"],
    characteristic: [11],
    mood: "swinging",
    fits: ["7", "9", "13"],
  }),
} satisfies Record<ScaleId, ScaleDef>);
