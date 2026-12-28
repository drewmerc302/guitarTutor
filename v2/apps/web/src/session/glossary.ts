/**
 * The words that explain what is on screen, for a new player: a line for each
 * chord type and scale, and the lines of the help sheet.
 *
 * In `CHORD_LINES` and `SCALE_LINES` an interval is written as the neck labels
 * it (b3, #4, 5, bb7, #11). One written after "no" or "not" ("no 2 or b6") is
 * one the type does not have. No other digits appear, so that the tests can
 * hold every line to the theory tables.
 */

import type { ChordQualityId, LabelMode, ScaleId } from "@gt/contracts";

export const CHORD_LINES: Record<ChordQualityId, string> = {
  maj: "1, 3, 5: bright and settled. A starting point for countless songs.",
  m: "1, b3, 5: the darker, sadder partner of a major chord.",
  dim: "1, b3, b5: tense and unsettled, often passing to another chord.",
  aug: "1, 3, #5: a stretched, uneasy sound that wants to move.",
  sus2: "1, 2, 5 with no 3: open, neither happy nor sad.",
  sus4: "1, 4, 5 with no 3: tension that often resolves to major.",
  "5": "Just 1 and 5, no 3. Strong and plain; common in rock.",
  "6": "Major chord plus 6. Sweet and warm; heard in swing and country.",
  m6: "Minor chord plus 6. Bittersweet, with a jazzy edge.",
  "6/9": "Major chord plus 6 and 9. Smooth; often ends a jazz tune.",
  "7": "Major chord plus b7. Restless, bluesy; pulls toward another chord.",
  maj7: "Major chord plus 7. Soft and dreamy; common in jazz and pop.",
  m7: "Minor chord plus b7. Smooth and mellow; common in soul and funk.",
  m7b5: "1, b3, b5, b7: tense. In minor keys, often leads to V.",
  dim7: "1, b3, b5, bb7: very tense, with evenly spaced notes.",
  mMaj7: "Minor chord plus 7. Dark and mysterious, like spy film music.",
  "9": "Major chord plus b7 and 9. Rich and funky.",
  maj9: "Major chord plus 7 and 9. Lush and gentle.",
  m9: "Minor chord plus b7 and 9. Deep and mellow; soul and jazz.",
  "11": "1, 5, b7, 9, 11 with no 3: open, floating; funk and soul.",
  m11: "Minor chord plus b7, 9 and 11. Wide and spacious; jazz, soul.",
  "13": "1, 3, 5, b7, 9, 13 with no 11: full; jazz and funk.",
  add9: "Major chord plus 9, no b7 or 7. A pop sparkle.",
  madd9: "Minor chord plus 9, no b7. Wistful and atmospheric.",
  "7sus4": "1, 4, 5, b7 with no 3: hangs in the air before resolving.",
  "7b9": "Major chord plus b7 and b9. Dark tension, often before minor.",
  "7#9": "Major chord plus b7 and #9. A gritty clash; blues, rock, funk.",
  "7#11": "Major chord plus b7 and #11. Bright, quirky tension in jazz.",
  "7b13": "1, 3, b7, b13 with no 5: moody, often before minor.",
  "7alt": "1, 3, #5, b7, #9: very tense; jazz players resolve it onward.",
};

export const SCALE_LINES: Record<ScaleId, string> = {
  ionian: "Notes 1 to 7. Bright; the yardstick other scales are measured against.",
  aeolian: "The major scale with b3, b6 and b7. Sad or serious.",
  dorian: "Natural minor with 6, not b6. Smooth; funk, jazz and rock.",
  phrygian: "Natural minor with b2, not 2. Dark, Spanish flavor; metal.",
  lydian: "The major scale with #4, not 4. Dreamy; heard in film music.",
  mixolydian: "The major scale with b7, not 7. Bluesy; rock and folk.",
  locrian: "Natural minor with b2 and b5. Very unstable and dark.",

  "melodic-minor": "The major scale with b3. Smooth and sly; a jazz staple.",
  "dorian-b2": "Dorian with b2, not 2. Dark and exotic; a jazz color.",
  "lydian-augmented": "Lydian with #5, not 5. Strange and floating; modern jazz.",
  "lydian-dominant": "Lydian with b7, not 7. Bright and playful over dominant chords.",
  "mixolydian-b6": "Mixolydian with b6, not 6. Bittersweet: major below, minor above.",
  "locrian-natural-2": "Locrian with 2, not b2. Tense but a bit softer; jazz.",
  altered: "1, b2, #2, 3, #4, b6, b7: very tense over dominant chords.",

  "harmonic-minor": "Natural minor with 7, not b7. Dramatic; classical and metal.",
  "locrian-natural-6": "Locrian with 6, not b6. Uneasy; a rarer color.",
  "ionian-augmented": "The major scale with #5, not 5. Shimmering and unsettled.",
  "dorian-sharp-4": "Dorian with #4, not 4. Folk flavor; Ukrainian and klezmer music.",
  "phrygian-dominant": "Phrygian with 3, not b3. Fiery; flamenco, klezmer and metal.",
  "lydian-sharp-2": "Lydian with #2, not 2. Exotic, bright and tense.",
  ultralocrian: "Locrian with b4 and bb7. Extremely tense; rare in practice.",

  "harmonic-major": "The major scale with b6, not 6. Sweet with a sad turn.",
  "dorian-b5": "Dorian with b5, not 5. Dark and uneasy; fairly rare.",
  "phrygian-b4": "Phrygian with b4, not 4. Tight, gritty and seldom heard.",
  "lydian-b3": "Lydian with b3, not 3. A minor sound with bite.",
  "mixolydian-b2": "Mixolydian with b2, not 2. Smoky tension over dominant chords.",
  "lydian-augmented-sharp-2": "Lydian with #2 and #5. Very bright and strange; rarely used.",
  "locrian-bb7": "Locrian, but bb7, not b7. Very tense; suits diminished chords.",

  "major-pentatonic": "Five notes: the major scale, no 4 or 7. Sunny; country, folk.",
  "minor-pentatonic": "Natural minor, no 2 or b6. Five notes, the heart of blues and rock.",
  "major-blues": "Major pentatonic plus b3. Easygoing, with a bluesy bend; country.",
  "minor-blues": "Minor pentatonic plus b5, the gritty blue note.",

  "whole-tone": "Six notes, each a whole step apart. Dreamy, no clear home.",
  "diminished-half-whole": "Steps alternate half and whole. Tense; used over dominant chords.",
  "diminished-whole-half": "Steps alternate whole and half. Suspenseful and symmetrical.",
  augmented: "Six notes, alternating wide and narrow steps. Eerie and shimmering.",

  "double-harmonic": "The major scale with b2 and b6. Ornate, with wide leaps.",
  "hungarian-minor": "Harmonic minor with #4, not 4. Stormy, Eastern European flavor.",
  hirajoshi: "1, 2, b3, 5, b6: a Japanese scale, calm and haunting.",
  "in-sen": "1, b2, 4, 5, b7: a Japanese scale, spare and still.",
  "bebop-dominant": "Mixolydian plus 7: eight notes for smooth jazz lines.",
};

/** What the key under the neck can show: the ids of `keyItems`, the faint notes by lens, and the items to come. */
export type DotLineId =
  | "root"
  | "chordTone"
  | "scaleTone"
  | "outside"
  | "inversion:0"
  | "inversion:1"
  | "inversion:2"
  | "a"
  | "b"
  | "both"
  | "faintScale"
  | "faintArpeggio"
  | "fingers"
  | "pickOrder"
  | "nextPosition"
  | "colorNote";

export const DOT_LINES: Record<DotLineId, string> = {
  root: "The note the scale or chord is named after. Find these first.",
  chordTone: "A note of the chord other than the root.",
  scaleTone: "A note of the scale or intervals on view, other than the root.",
  outside: "A note of the chord that is not in the scale shown with it.",
  "inversion:0": "A triad with the root as its lowest note.",
  "inversion:1": "A triad with its middle note, usually the 3rd, as the lowest.",
  "inversion:2": "A triad with the 5th as its lowest note.",
  a: "A note of the pattern named in the title, not of the overlay.",
  b: "A note of the overlay, not of the pattern named in the title.",
  both: "A note the two patterns share. A good place to move between them.",
  faintScale: "The same scale elsewhere on the neck, outside the position you are on.",
  faintArpeggio: "The same arpeggio elsewhere on the neck, outside the shape you are on.",
  fingers: "Fretting fingers: 1 index, 2 middle, 3 ring, 4 little. 0 is an open string.",
  pickOrder: "Numbers and a dashed line show picking order, from the lowest string to the highest.",
  nextPosition: "A dashed outline and plain rings show the next box or shape up the neck.",
  colorNote: "A small ring beside a blues box: a note to pass through or bend to, not one to rest on.",
};

export const LABEL_LINES: Record<Exclude<LabelMode, "none">, string> = {
  degree: "Each note's number counted from the root: 1 is the root, b3 a minor third.",
  note: "The letter names of the notes, spelled to suit the key.",
  finger: "Which finger frets it: 1 index, 2 middle, 3 ring, 4 little, 0 open.",
};

export const WORDS: readonly { word: string; line: string }[] = [
  { word: "root", line: "The note a chord or scale is named after." },
  { word: "interval", line: "The distance between two notes, counted in semitones." },
  { word: "semitone", line: "The distance of one fret. Twelve semitones make an octave." },
  { word: "box", line: "A patch of a few frets where part of a scale lies across the strings." },
  { word: "diagonal", line: "A scale laid out along the neck: the same block of notes moves up as you cross the strings." },
  { word: "blues boxes", line: "Four places blues solos are often played in. They mix the minor and the major pentatonic of one key." },
  { word: "CAGED", line: "A map of the neck in five movable shapes, from the open C, A, G, E and D chords." },
  { word: "three notes per string", line: "A way to lay out a seven-note scale with three notes on each string." },
  { word: "voicing", line: "One way to arrange a chord's notes: which octaves, which strings, what order. Tap a root on the neck to see the shape built on it." },
  { word: "barre", line: "One finger laid flat across several strings at the same fret." },
  { word: "arpeggio", line: "The notes of a chord played one at a time." },
  { word: "sweep picking", line: "Moving the pick across strings in one smooth stroke, sounding each note separately." },
  { word: "triad", line: "A chord of three notes, such as the root, 3rd and 5th." },
  { word: "inversion", line: "A chord with a note other than the root at the bottom." },
  { word: "mode", line: "A scale made by treating a different note of another scale as home." },
  { word: "key", line: "The home note and scale that a piece of music is built around." },
  { word: "relative minor", line: "The minor key with the same notes as a major key: A minor for C major." },
];
