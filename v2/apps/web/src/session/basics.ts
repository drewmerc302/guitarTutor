/**
 * The first lessons: the drills of Practice again, with next to nothing to choose. They have an explorer and a practice of
 * their own over the same profile and the same sound, so that nothing done here changes how the full pages are set up, and
 * nothing set there gets in the way of a beginner: always standard tuning, the finger on every note, a count-in, one note a
 * click.
 */

import type { ChordDiagramVM, ChordQualityId, ChordSymbol, Instrument, NoteName, ScaleId, Settings, Voicing } from "@gt/contracts";
import { chordDiagramVM } from "@gt/viewmodels";
import { instrumentOf, type Core } from "./core";
import { DEFAULT_EXERCISE, DEFAULT_SETTINGS } from "./defaults";
import { createExplorer, type Explorer, type NeckLimits } from "./explore";
import { FIRST_SONGS } from "./firstSongs";
import { shapeOf } from "./make";
import { chordOf, chordText } from "./music";
import { createPractice, FIRST_TEMPO, type Practice, type PracticeDeps } from "./practice";
import { createEmitter } from "./store";
import { createTuner, type Tuner } from "./tuner";

/** One shape a beginner learns: what its button says, the chord, its frets from the thickest string, and its finger where the usual one is not the first that is found. */
export interface FirstChord {
  label: string;
  chord: string;
  frets: string;
  fingers: string;
}

/** The open shapes, easiest first. */
export const OPEN_CHORDS: readonly FirstChord[] = [
  { label: "Em", chord: "Em", frets: "022000", fingers: "023000" },
  { label: "Am", chord: "Am", frets: "x02210", fingers: "x02310" },
  { label: "E", chord: "E", frets: "022100", fingers: "023100" },
  { label: "A", chord: "A", frets: "x02220", fingers: "x01230" },
  { label: "D", chord: "D", frets: "xx0232", fingers: "xx0132" },
  { label: "Dm", chord: "Dm", frets: "xx0231", fingers: "xx0231" },
  { label: "G", chord: "G", frets: "320003", fingers: "210003" },
  { label: "C", chord: "C", frets: "x32010", fingers: "x32010" },
];
/** Those that need a finger flat over several strings. */
export const BAR_CHORDS: readonly FirstChord[] = [
  { label: "F easy", chord: "F", frets: "xx3211", fingers: "xx3211" },
  { label: "F full", chord: "F", frets: "133211", fingers: "134211" },
  { label: "Fm", chord: "Fm", frets: "133111", fingers: "134111" },
  { label: "Gm", chord: "Gm", frets: "355333", fingers: "134111" },
  { label: "Cm", chord: "Cm", frets: "x35543", fingers: "x13421" },
];
const FIRST_CHORDS = [...OPEN_CHORDS, ...BAR_CHORDS];

/** From the thickest string as it is written to the thinnest first as it is kept. */
const parse = (text: string): (number | null)[] => [...text].map((c) => (c === "x" ? null : Number(c))).reverse();

/** The scales, all from the fifth fret of the thickest string. Those of seven notes go from root to root, two octaves; the pentatonic is the box that everybody knows. */
const PLACES: Partial<Record<ScaleId, { system: "box" | "caged"; id: string; rootToRoot?: boolean }>> = {
  "minor-pentatonic": { system: "box", id: "box-1" },
  ionian: { system: "caged", id: "E", rootToRoot: true },
  aeolian: { system: "caged", id: "E", rootToRoot: true },
};

function shapesOf(chord: ChordSymbol, instrument: Instrument): readonly Voicing[] {
  const name = chordText(chord);
  return FIRST_CHORDS.filter((c) => c.chord === name).flatMap((c) => {
    const shape = shapeOf(instrument, chord, parse(c.frets));
    if (shape === null) return [];
    // Where the hand is another than the one that was found, so are the fingers that lie flat: only the first one does here.
    const flat = [...c.fingers].filter((f) => f === "1").length > 1;
    return [{ ...shape, fingers: parse(c.fingers) as Voicing["fingers"], barres: flat ? shape.barres : [] }];
  });
}

const LIMITS: NeckLimits = {
  frets: (type) => (type === "scale" ? { loFret: 3, hiFret: 9 } : { loFret: 0, hiFret: 5 }),
  shapes: shapesOf,
  place: (scale) => PLACES[scale],
};

/** The core as the first lessons have it: the same profile, and settings, a tempo and notes on the device of their own. */
function lessonCore(core: Core): Core {
  const changed = createEmitter();
  const instrument = instrumentOf(DEFAULT_SETTINGS.tuning, 0) as Instrument;
  let tempo = FIRST_TEMPO;
  let made: { from: Settings; settings: Settings } | undefined;
  return {
    ...core,
    settings() {
      const from = core.settings();
      if (made?.from !== from) {
        const { tuning, capo } = DEFAULT_SETTINGS;
        made = { from, settings: { ...from, tuning, capo, labels: "finger", chordLabels: "finger", colorBy: "finger", orientation: "horizontal", countIn: 1 } };
      }
      return made.settings;
    },
    instrument: () => instrument,
    borrowInstrument: () => undefined,
    borrowedNote: () => null,
    tempo: () => tempo,
    setTempo(bpm) {
      if (!Number.isFinite(bpm)) return;
      tempo = Math.min(400, Math.max(20, Math.round(bpm)));
      changed.emit();
    },
    // One history for both; how a drill was left is told apart.
    kept: (name) => core.kept(name === "practice-log" ? name : `basics-${name}`),
    // These songs are not in the Library.
    played: () => undefined,
    onChange(listener) {
      core.onChange(listener);
      changed.subscribe(listener);
    },
  };
}

export interface Lessons {
  explore: Explorer;
  practice: Practice;
  tuner: Tuner;
}

export function createLessons(core: Core, deps: Pick<PracticeDeps, "play" | "silencePlayer">, quiet: () => void): Lessons {
  const own = lessonCore(core);
  const parts: { practice?: Practice } = {};
  const explore = createExplorer(own, () => parts.practice?.sounds() ?? false, LIMITS);
  const titles = new Map(FIRST_SONGS.map((s) => [s.id, s.title]));
  const practice = createPractice(own, {
    ...deps,
    explorer: explore,
    add: () => null,
    savedAs: () => undefined,
    made: () => undefined,
    isAs: () => false,
    update: () => undefined,
    progressions: () => [],
    openItem: () => undefined,
    titles: () => titles,
    song: (id) => FIRST_SONGS.find((s) => s.id === id) ?? null,
    sheets: () => [],
    setTiming: () => undefined,
    // A strum on each beat: the first chords are hard enough without an up.
    pattern: "S03",
    exercise: { ...DEFAULT_EXERCISE, rhythm: "quarters" },
    rootToRoot: (scale) => PLACES[scale]?.rootToRoot === true,
  });
  parts.practice = practice;
  return { explore, practice, tuner: createTuner(own, quiet) };
}

/** The chord of a button as a lens takes it. */
export function lessonChord({ chord }: FirstChord): { root: NoteName; quality: ChordQualityId } {
  const found = chordOf(chord) ?? { root: { letter: "E", accidental: 0 } as const, quality: "m" as const };
  return { root: found.root, quality: found.quality };
}

/** The shape of a button as a box, with the fingers it is taught with. */
export function lessonBox(first: FirstChord): ChordDiagramVM | null {
  const chord = chordOf(first.chord);
  const instrument = instrumentOf(DEFAULT_SETTINGS.tuning, 0);
  const shape = chord === null || chord === undefined || instrument === undefined ? undefined : shapesOf(chord, instrument)[lessonShape(first)];
  return chord === null || chord === undefined || shape === undefined ? null : chordDiagramVM(chord, shape);
}

/** Which of the shapes of its chord a button is. */
export const lessonShape = (first: FirstChord): number => FIRST_CHORDS.filter((c) => c.chord === first.chord).indexOf(first);
