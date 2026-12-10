import type {
  ChordDiagramVM,
  ContextMarker,
  DegreeLabel,
  FretboardFrame,
  Instrument,
  Key,
  MarkerRole,
  MarkerSettings,
  MarkerVM,
  NeckVM,
  StringVM,
  StrumGridVM,
  StrumPattern,
  TabRibbonVM,
  Voicing,
} from "@gt/contracts";
import { chordDiagramVM, markerVMs, neckVM, stringVMs, strumGridVM } from "@gt/viewmodels";

/*
 * Static sample view-models for the reference gallery. They are built with the
 * view-model builders from literal data, so the gallery needs no engine
 * import: a standard-tuning instrument, a hand-written frame of B minor
 * pentatonic box 1 with a full-step bend halfway through its rise, an open C
 * chord and a G barre chord, and a strumming pattern.
 */

const INSTRUMENT: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 22 };
const KEY: Key = { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" };

const ctx = (
  string: number,
  fret: number,
  role: MarkerRole,
  degree: DegreeLabel,
  note: string,
  finger: 1 | 2 | 3 | 4,
): ContextMarker => ({ string, fret, role, tier: "current", labels: { degree, note }, finger });

const FRAME: FretboardFrame = {
  tick: 2400,
  seconds: 1.25,
  segment: 0,
  title: "B minor pentatonic, box 1 (sample)",
  context: [
    ctx(6, 7, "root", "1", "B", 1),
    ctx(6, 10, "scaleTone", "b3", "D", 4),
    ctx(5, 7, "scaleTone", "4", "E", 1),
    ctx(5, 9, "scaleTone", "5", "F#", 3),
    ctx(4, 7, "scaleTone", "b7", "A", 1),
    ctx(4, 9, "root", "1", "B", 3),
    ctx(3, 7, "scaleTone", "b3", "D", 1),
    ctx(3, 9, "scaleTone", "4", "E", 3),
    ctx(2, 7, "scaleTone", "5", "F#", 1),
    ctx(2, 10, "scaleTone", "b7", "A", 4),
    ctx(1, 7, "root", "1", "B", 1),
    ctx(1, 10, "scaleTone", "b3", "D", 4),
  ],
  dimmed: [],
  suppressed: [{ string: 4, fret: 9 }],
  visiting: [],
  active: [
    {
      eventId: "1920/3",
      string: 3,
      fret: 9,
      finger: 3,
      via: "pick",
      progress: 0.25,
      pitchOffset: 1,
      bend: { phase: "rising", target: 2, ghost: { string: 3, fret: 11, label: "5" }, amount: "full" },
      labels: { degree: "4", note: "E", sounding: "b5" },
      flags: { palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: 0 },
    },
  ],
  upcoming: [
    {
      eventId: "3840/3",
      string: 3,
      fret: 7,
      finger: 1,
      leadTicks: 1440,
      next: true,
      labels: { degree: "b3", note: "D" },
    },
    {
      eventId: "4320/2",
      string: 2,
      fret: 7,
      finger: 1,
      leadTicks: 1920,
      next: false,
      labels: { degree: "5", note: "F#" },
    },
  ],
  bar: { index: 0, beat: 3.5 },
  camera: { loFret: 5, hiFret: 12 },
};

export interface NeckSample {
  neck: NeckVM;
  markers: MarkerVM[];
  strings: StringVM[];
  title: string;
}

/** The sample neck: the bend frame drawn across the strings, labelled by degree, coloured by finger. */
export function sampleNeck(): NeckSample {
  const settings: MarkerSettings = { depiction: "across", labels: "degree", colorBy: "finger" };
  const neck = neckVM({ instrument: INSTRUMENT, viewport: FRAME.camera, orientation: "horizontal", handedness: "right" });
  return {
    neck,
    markers: markerVMs(FRAME, neck, settings, { key: KEY, instrument: INSTRUMENT }),
    strings: stringVMs(FRAME, neck, settings),
    title: FRAME.title,
  };
}

/** A hand-written ribbon: two bars, a bend and its release, a hammer-on, vibrato, a palm-mute span and a loop. */
export function sampleRibbon(): TabRibbonVM {
  return {
    lines: 6,
    bars: [
      {
        index: 0,
        sourceBar: 0,
        label: "1",
        x0: 0,
        x1: 0.5,
        columns: [
          { tick: 0, x: 0.04, frets: [{ string: 4, text: "7", eventId: "0/4" }] },
          { tick: 960, x: 0.14, frets: [{ string: 3, text: "9", eventId: "960/3" }] },
          { tick: 1920, x: 0.26, frets: [{ string: 3, text: "9", eventId: "1920/3" }] },
          { tick: 2880, x: 0.4, frets: [{ string: 2, text: "(7)", eventId: "2880/2" }] },
        ],
      },
      {
        index: 1,
        sourceBar: 1,
        label: "2",
        x0: 0.5,
        x1: 1,
        columns: [
          { tick: 3840, x: 0.54, frets: [{ string: 2, text: "7", eventId: "3840/2" }, { string: 5, text: "x", eventId: "3840/5" }] },
          { tick: 4320, x: 0.64, frets: [{ string: 2, text: "10", eventId: "4320/2" }] },
          { tick: 4800, x: 0.74, frets: [{ string: 1, text: "<12>", eventId: "4800/1" }] },
          { tick: 5760, x: 0.9, frets: [{ string: 4, text: "7", eventId: "5760/4" }] },
        ],
      },
    ],
    glyphs: [
      { kind: "bend", string: 3, x: 0.26, text: "full" },
      { kind: "release", string: 3, x: 0.34 },
      { kind: "ghost", string: 2, x: 0.4 },
      { kind: "slur", string: 2, x: 0.54, x2: 0.64, text: "H" },
      { kind: "dead", string: 5, x: 0.54 },
      { kind: "harmonic", string: 1, x: 0.74 },
      { kind: "vibrato", string: 4, x: 0.9, x2: 0.98 },
      { kind: "palm-mute", x: 0.5, x2: 0.8 },
      { kind: "slide", string: 4, x: 0.04, x2: 0.12, text: "/" },
    ],
    playheadX: 0.3,
    loop: { x1: 0.5, x2: 0.9 },
  };
}

const C_MAJOR = { root: { letter: "C", accidental: 0 }, quality: "maj" } as const;
const G_MAJOR = { root: { letter: "G", accidental: 0 }, quality: "maj" } as const;

/** Open C, x32010: arrays run from string 1 (high e) to string 6 (low E). */
const OPEN_C: Voicing = {
  frets: [0, 1, 0, 2, 3, null],
  fingers: [0, 1, 0, 2, 3, null],
  barres: [],
  baseFret: 1,
  toneRoles: ["third", "root", "fifth", "third", "root", null],
  omitted: [],
  source: "authored",
  difficulty: 1,
};

/** G as an E-shape barre at fret 3: 355433. */
const BARRE_G: Voicing = {
  frets: [3, 3, 4, 5, 5, 3],
  fingers: [1, 1, 2, 4, 3, 1],
  barres: [{ fret: 3, fromString: 1, toString: 6, finger: 1 }],
  baseFret: 3,
  toneRoles: ["root", "fifth", "third", "root", "fifth", "root"],
  omitted: [],
  source: "caged",
  difficulty: 3,
};

export function sampleChords(): ChordDiagramVM[] {
  return [chordDiagramVM(C_MAJOR, OPEN_C, 1, 4), chordDiagramVM(G_MAJOR, BARRE_G, 2, 4)];
}

const PATTERN: StrumPattern = {
  meter: [4, 4],
  slotsPerBeat: 2,
  swing: 50,
  bars: ["D.DU.UDU"],
  accents: [0],
  tripletHand: "alternate",
};

/** The strumming pattern with the slot at tick 960 current. */
export function sampleStrum(): StrumGridVM {
  return strumGridVM(PATTERN, 960);
}
