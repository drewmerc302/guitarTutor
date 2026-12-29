/**
 * A drill through the keys (ledger J70), after the cycle 4 routine: one thing, a note, a chord, an arpeggio, a scale or a
 * lick, moved through twelve keys, either in one place on the neck or up the whole neck in each key. It is made as one
 * piece from what the engine gives: `noteMap`, `cagedForms`, `arpeggioShapes` and `positions`. It runs on without a gap:
 * the next key begins on the beat after the last note of the one before, wherever in the bar that is. Each shape is one
 * segment of the piece's lens track, so the neck shows what is played now, and what comes next with it ({@link withNextKey}).
 */

import type { ArpeggioQualityId, Beat, CagedShape, ChordDiagramVM, ChordQualityId, ChordSymbol, FretboardFrame, FretWindow, Instrument, Lens, LensSegment, Note, NoteName, ScaleId, Score, Voicing } from "@gt/contracts";
import { arpeggioShapes, assignFingers, cagedForms, describeVoicing, noteMap, positions } from "@gt/fretboard";
import { CHORDS, SCALES, pc } from "@gt/theory";
import { chordDiagramVM } from "@gt/viewmodels";
import { instrumentOf } from "./core";
import { no, voiceChords, type Made } from "./make";
import { QUALITIES, chordText, noteText, scaleWords } from "./music";
import { preparePiece } from "./piece";
import type { PreparedPiece } from "./host/protocol";
import type { DrillChordShape, DrillOrder, DrillSystem, DrillThing } from "./types";
import type { DrillRecipe } from "./storage/types";

const TRACK = "track-1";
const BEAT = 960;
const BAR = 4 * BEAT;

/** The position of a scale, and the shape of a chord or an arpeggio, that is all of them in turn, up the neck. */
export const UP = "up";

/** A drill as made. */
export interface Drilled {
  piece: PreparedPiece;
  /** What it is called. */
  title: string;
  /** Each step as it is named large, "G" or "G7", in the order played: one for each key, or one for each shape where a key has several. */
  keys: readonly string[];
  /** The shape of each step as a box, for chords; empty for the rest. */
  diagrams: readonly ChordDiagramVM[];
  /** Which shape or position each step is, where a key has several; empty for the rest. */
  where: readonly string[];
}

const FLATS: readonly NoteName[] = [
  { letter: "C", accidental: 0 },
  { letter: "D", accidental: -1 },
  { letter: "D", accidental: 0 },
  { letter: "E", accidental: -1 },
  { letter: "E", accidental: 0 },
  { letter: "F", accidental: 0 },
  { letter: "G", accidental: -1 },
  { letter: "G", accidental: 0 },
  { letter: "A", accidental: -1 },
  { letter: "A", accidental: 0 },
  { letter: "B", accidental: -1 },
  { letter: "B", accidental: 0 },
];

const STEPS: Readonly<Record<DrillOrder, number>> = { fourths: 5, fifths: 7, "half-steps": 1 };
const ORDER_WORDS: Readonly<Record<DrillOrder, string>> = { fourths: "cycle 4", fifths: "in fifths", "half-steps": "in half steps" };

/**
 * The twelve keys from `start`, each a fourth, a fifth or a half step above the one before. The first is spelled as
 * given; the rest the usual way: flats (Bb, Eb, Ab, Db), and F sharp where the circle turns to sharps; in half steps that one is Gb.
 */
export function drillKeys(order: DrillOrder, start: NoteName): NoteName[] {
  const first = pc(start);
  return Array.from({ length: 12 }, (_, i) => {
    if (i === 0) return start;
    const p = (first + STEPS[order] * i) % 12;
    return order !== "half-steps" && p === 6 ? { letter: "F", accidental: 1 } : (FLATS[p] as NoteName);
  });
}

/** One place on the neck. */
interface Place {
  string: number;
  fret: number;
  midi: number;
}

/** One shape in one key: its name, the lens that shows it and what is played. */
interface Step {
  name: string;
  lens: Lens;
  /** What is played, in order: one place for a note, all of its strings for a chord. */
  strikes: readonly (readonly Place[])[];
  /** Where it is on the neck: these places are lit, and no others. */
  cells: readonly Place[];
  /** It is the last of its key: what comes next starts on a beat. */
  last: boolean;
  diagram?: ChordDiagramVM;
  where?: string;
}

const placeOf = (inst: Instrument, string: number, fret: number): Place => ({ string, fret, midi: (inst.tuning[string - 1] as number) + inst.capo + fret });

/** Low to high; the same pitch on two strings is two places, the lower string first. */
const byPitch = (a: Place, b: Place): number => a.midi - b.midi || b.string - a.string;

const lensOf = (key: { tonic: NoteName; mode: DrillRecipe["mode"] }, rest: Partial<Lens>): Lens => ({
  key,
  degreesRelativeTo: "key",
  labels: "note",
  colorBy: "role",
  ghosts: false,
  ...rest,
});

/** The frets a shape spans, with a fret each side so that its neighbors show. */
function windowOf(inst: Instrument, frets: readonly number[]): { system: "window"; loFret: number; hiFret: number } {
  return { system: "window", loFret: Math.max(0, Math.min(...frets) - 1), hiFret: Math.min(inst.frets, Math.max(...frets) + 1) };
}

/** The fret on a string where a note is first found, from the open string up. */
const firstFret = (inst: Instrument, string: number, note: NoteName): number => (((pc(note) - (inst.tuning[string - 1] as number) - inst.capo) % 12) + 12) % 12;

/** How far a hand reaches without moving, for one note after another. */
const REACH = 2;

/** The highest fret one note is looked for on: most guitars have no more. */
const TOP_FRET = 22;

/** Places up the neck as the hand goes: what it reaches where it is, from the lowest string to the highest, then on to the next place. */
export function upTheNeck<P extends { string: number; fret: number }>(places: readonly P[]): P[] {
  const left = [...places].sort((a, b) => a.fret - b.fret);
  const out: P[] = [];
  while (left[0] !== undefined) {
    const { fret } = left[0];
    const here = left.filter((p) => p.fret <= fret + REACH);
    out.push(...here.sort((a, b) => b.string - a.string || a.fret - b.fret));
    left.splice(0, here.length);
  }
  return out;
}

/** One note: every place it has on the neck, the open strings too, or the lowest it has on one string. */
function noteSteps(recipe: DrillRecipe, string: number | undefined, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  if (string !== undefined && inst.tuning[string - 1] === undefined) return no("no-string", "This neck has no such string. Choose another.");
  const hidden = SCALES[recipe.mode].intervals.filter((i) => i !== 0);
  const steps: Step[] = [];
  for (const tonic of keys) {
    const found = string === undefined ? noteMap(inst, [pc(tonic)], { hiFret: Math.min(inst.frets, TOP_FRET) }) : undefined;
    const places =
      string !== undefined
        ? [placeOf(inst, string, firstFret(inst, string, tonic))]
        : upTheNeck(found?.ok === true ? found.value.map((n) => placeOf(inst, n.string, n.fret)) : []);
    if (places.length === 0) return no("no-places", `${noteText(tonic)} is not on this neck. Choose another tuning.`);
    steps.push({
      name: noteText(tonic),
      lens: lensOf({ tonic, mode: recipe.mode }, { hiddenDegrees: hidden, position: windowOf(inst, places.map((n) => n.fret)) }),
      strikes: places.map((p) => [p]),
      cells: places,
      last: true,
    });
  }
  return { ok: true, value: steps };
}

/** Barre shapes of the kinds of chord that have no five CAGED shapes: frets from the lowest string up, the root at 0. */
const BARRES: Readonly<Partial<Record<ChordQualityId, Readonly<Record<"E" | "A", readonly (number | null)[]>>>>> = {
  "7sus4": { E: [0, 2, 0, 2, 0, 0], A: [null, 0, 2, 0, 3, 0] },
  m7b5: { E: [0, null, 0, 0, -1, null], A: [null, 0, 1, 0, 1, null] },
};

/** The CAGED shape a voicing is, by the string of its root and which way it goes from there. */
function letterOf(voicing: Voicing): CagedShape | undefined {
  const low = [...voicing.frets].reverse();
  const root = low.findIndex((f) => f !== null);
  const at = low[root];
  const then = low[root + 1];
  if (at == null || then == null) return root === 2 ? "D" : undefined;
  if (root === 2) return "D";
  return root === 0 ? (then < at ? "G" : "E") : root === 1 ? (then < at ? "C" : "A") : undefined;
}

/** Frets, the first string first, as a voicing with fingers; `undefined` when a hand cannot hold it. */
function voicingOf(inst: Instrument, chord: ChordSymbol, frets: (number | null)[]): Voicing | undefined {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const plain: Voicing = { frets, fingers: frets.map(() => null), barres: [], baseFret: Math.max(0, ...fretted) > 4 ? Math.min(...fretted) : 1, toneRoles: [], omitted: [], source: "caged", difficulty: 0 };
  const { roles, omitted } = describeVoicing(plain, chord, inst);
  const made = assignFingers({ ...plain, toneRoles: roles, omitted: omitted.map((o) => o.interval) });
  return made.ok ? made.value : undefined;
}

/** The shapes of a chord that move up the neck, each with its CAGED letter, the lowest first. Empty when it has none on this neck. */
function formsOf(inst: Instrument, chord: ChordSymbol): { letter: CagedShape; voicing: Voicing }[] {
  const five = cagedForms(inst, chord).flatMap((voicing) => {
    const letter = letterOf(voicing);
    return letter === undefined ? [] : [{ letter, voicing }];
  });
  const barres = BARRES[chord.quality];
  if (five.length > 0 || barres === undefined || !standardSix(inst)) return five;
  return (["E", "A"] as const)
    .flatMap((letter) => {
      const root = firstFret(inst, letter === "E" ? 6 : 5, chord.root);
      // A shape that reaches behind the nut is played an octave up.
      const up = root + Math.min(...barres[letter].map((f) => f ?? 0)) < 0 ? root + 12 : root;
      const voicing = voicingOf(inst, chord, barres[letter].map((f) => (f === null ? null : f + up)).reverse());
      return voicing === undefined ? [] : [{ letter, voicing, up }];
    })
    .sort((a, b) => a.up - b.up);
}

/** The barre shape with its root on the sixth or the fifth string: it stays a barre, so at the nut it is played at the 12th fret. */
function barreOf(inst: Instrument, chord: ChordSymbol, letter: "E" | "A"): Voicing | undefined {
  const voicing = formsOf(inst, chord).find((f) => f.letter === letter)?.voicing;
  return voicing?.frets.includes(0) === true ? voicingOf(inst, chord, voicing.frets.map((f) => (f === null ? null : f + 12))) : voicing;
}

/** Six strings as far apart as on a standard guitar: the shapes that are written down fit it. */
const standardSix = (inst: Instrument): boolean => inst.tuning.length === 6 && [5, 4, 5, 5, 5].every((step, i) => (inst.tuning[i] as number) - (inst.tuning[i + 1] as number) === step);

/** Whether a kind of chord can be moved through the keys in this shape. */
export function hasShape(inst: Instrument, quality: ChordQualityId, shape: DrillChordShape): boolean {
  if (shape === "near") return true;
  const chord: ChordSymbol = { root: { letter: "C", accidental: 0 }, quality };
  return shape === "up" ? formsOf(inst, chord).length > 1 : barreOf(inst, chord, shape) !== undefined;
}

/** The kinds of chord a drill goes through in turn, a lap of the keys each: each is the one before it with a finger or two moved. */
export const TURNS: Readonly<Record<Exclude<DrillChordShape, "near">, readonly ChordQualityId[]>> = {
  up: ["maj", "7", "m", "m7", "maj7"],
  E: ["maj", "7", "m", "m7", "7sus4"],
  A: ["maj7", "7", "m7", "m7b5"],
};

const cellsOf = (inst: Instrument, voicing: Voicing): Place[] => voicing.frets.flatMap((fret, i) => (fret === null ? [] : [placeOf(inst, i + 1, fret)])).reverse();

function chordSteps(recipe: DrillRecipe, thing: Extract<DrillThing, { kind: "chord" }>, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  if (!Object.hasOwn(CHORDS, thing.quality)) return no("no-chord", "The app does not know that kind of chord. Choose another.");
  const { shape } = thing;
  const steps: Step[] = [];
  const add = (chord: ChordSymbol, voicing: Voicing, last = true, where?: string): void => {
    const cells = cellsOf(inst, voicing);
    steps.push({
      name: chordText(chord),
      lens: lensOf({ tonic: chord.root, mode: recipe.mode }, { chord, degreesRelativeTo: "chord", position: windowOf(inst, cells.map((c) => c.fret)) }),
      strikes: [cells],
      cells,
      last,
      diagram: chordDiagramVM(chord, voicing),
      ...(where === undefined ? {} : { where }),
    });
  };
  if (shape === "near") {
    // One voicing a key, each chosen for the shortest way from the one before, and from the last back to the first.
    for (const { chord, options, pick } of voiceChords(inst, keys.map((root) => ({ chord: { root, quality: thing.quality }, voicing: null })))) {
      const voicing = options[pick];
      if (voicing === undefined) return no("no-voicing", `${chordText(chord)} cannot be played in this tuning. Choose another kind of chord.`);
      add(chord, voicing);
    }
    return { ok: true, value: steps };
  }
  for (const quality of thing.turn === true ? TURNS[shape] : [thing.quality]) {
    for (const root of keys) {
      const chord: ChordSymbol = { root, quality };
      if (shape === "up") {
        const forms = formsOf(inst, chord);
        if (forms.length === 0) return no("no-shape", `${chordText(chord)} has no shapes that move up this neck. Choose Nearest, or another kind of chord.`);
        forms.forEach(({ letter, voicing }, i) => add(chord, voicing, i === forms.length - 1, `${letter} shape`));
      } else {
        const voicing = barreOf(inst, chord, shape);
        if (voicing === undefined) return no("no-shape", `${chordText(chord)} has no barre shape on this neck. Choose Nearest, or another kind of chord.`);
        add(chord, voicing);
      }
    }
  }
  return { ok: true, value: steps };
}

/** The notes of a shape from low to high, or from high to low; a pitch that is on two strings is played once, on the lower. */
function runOf(places: readonly Place[], down: boolean): Place[] {
  const up = [...places].sort(byPitch).filter((p, i, all) => all[i - 1]?.midi !== p.midi);
  return down ? up.reverse() : up;
}

/**
 * The runs of one key. In one position it goes up and back. Up the neck it goes up through the first position, down through
 * the next and up through the one after, so that the hand only ever moves on to the position beside it.
 */
function runSteps(shapes: readonly { places: readonly Place[]; lens: Lens; where: string }[], name: string): Step[] {
  const alone = shapes.length === 1;
  return shapes.map(({ places, lens, where }, i) => {
    const run = runOf(places, i % 2 === 1);
    const played = alone ? [...run, ...run.slice(0, -1).reverse()] : run;
    return { name, lens, strikes: played.map((p) => [p]), cells: places, last: i === shapes.length - 1, ...(alone ? {} : { where }) };
  });
}

const lowest = (places: readonly Place[]): number => Math.min(...places.map((p) => p.fret));

function arpeggioSteps(recipe: DrillRecipe, thing: Extract<DrillThing, { kind: "arpeggio" }>, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  const steps: Step[] = [];
  for (const root of keys) {
    const chord: ChordSymbol = { root, quality: thing.quality };
    const found = arpeggioShapes(inst, root, thing.quality as ArpeggioQualityId);
    const shapes = (found.ok ? found.value : [])
      .filter((s) => s.notes.length > 0 && (thing.shape === UP || s.form === thing.shape))
      .map((s) => ({ form: s.form, places: s.notes.map((n) => placeOf(inst, n.string, n.fret)) }))
      .sort((a, b) => lowest(a.places) - lowest(b.places));
    if (shapes.length === 0) {
      return no("no-arpeggio", `${chordText(chord)} has no arpeggio shape on this neck. Choose major, minor, 7, minor 7, major 7, diminished, augmented, half diminished or diminished 7.`);
    }
    const lens = (places: readonly Place[]): Lens => lensOf({ tonic: root, mode: recipe.mode }, { chord, degreesRelativeTo: "chord", position: windowOf(inst, places.map((n) => n.fret)) });
    steps.push(...runSteps(shapes.map(({ form, places }) => ({ places, where: `${form} shape`, lens: lens(places) })), chordText(chord)));
  }
  return { ok: true, value: steps };
}

const SYSTEM_WORDS: Readonly<Record<DrillSystem, string>> = { box: "five boxes", "3nps": "three notes a string", caged: "CAGED shapes" };

function scaleSteps(recipe: DrillRecipe, thing: Extract<DrillThing, { kind: "scale" }>, inst: Instrument, keys: readonly NoteName[]): Made<{ steps: Step[]; label: string }> {
  if (!Object.hasOwn(SCALES, thing.scale)) return no("no-scale", "The app does not know that scale. Choose another.");
  const name = scaleWords(thing.scale);
  const steps: Step[] = [];
  let label = "";
  for (const tonic of keys) {
    const all = positions(inst, tonic, thing.scale, thing.system);
    if (!all.ok) return no("no-positions", `${name} has no ${SYSTEM_WORDS[thing.system]} to practice. Choose another way to cut the neck, or another scale.`);
    const every = thing.position === UP;
    const wanted = every ? [...all.value].sort((a, b) => a.loFret - b.loFret || a.hiFret - b.hiFret) : all.value.filter((p) => p.id === thing.position);
    if (wanted.length === 0) {
      return no("no-position", `${name} in ${SYSTEM_WORDS[thing.system]} has no position "${thing.position}". Choose one of ${all.value.map((p) => p.label).join(", ")}.`);
    }
    label = every ? "up the neck" : (wanted[0]?.label ?? "").toLowerCase();
    const shapes = wanted.map((p) => ({
      places: p.notes.map((n) => placeOf(inst, n.string, n.fret)),
      where: p.label,
      lens: lensOf({ tonic, mode: recipe.mode }, { scale: thing.scale, position: { system: thing.system, id: p.id } }),
    }));
    steps.push(...runSteps(shapes, noteText(tonic)));
  }
  return { ok: true, value: { steps, label } };
}

/** A lick of our own in the first box of the blues scale, down through the flat fifth to the root: string, and frets above the root on the lowest string. */
const LICK: readonly (readonly [string: number, fret: number])[] = [[2, 3], [2, 0], [3, 3], [3, 2], [3, 0], [4, 2], [4, 0], [4, 2]];
const LICK_SCALE: ScaleId = "minor-blues";

function lickSteps(recipe: DrillRecipe, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  if (!standardSix(inst)) return no("no-lick", "The lick is written for six strings tuned like a standard guitar. Choose another tuning, or something else to practice.");
  return {
    ok: true,
    value: keys.map((tonic) => {
      const root = firstFret(inst, 6, tonic);
      const places = LICK.map(([string, fret]) => placeOf(inst, string, root + fret));
      return {
        name: noteText(tonic),
        lens: lensOf({ tonic, mode: recipe.mode }, { scale: LICK_SCALE, position: windowOf(inst, places.map((p) => p.fret)) }),
        strikes: places.map((p) => [p]),
        cells: places,
        last: true,
      };
    }),
  };
}

function noteOf(p: Place, accent: boolean): Note {
  return { string: p.string, fret: p.fret, midi: p.midi, palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: accent ? 1 : 0, tap: false };
}

/** Ticks from one strike to the next. A chord is strummed on each of its beats; of anything else there are `pace` notes to a beat, and two of the lick. */
const slotOf = (thing: DrillThing): number => (thing.kind === "chord" ? BEAT : BEAT / (thing.kind === "lick" ? 2 : thing.pace));

/**
 * What is played in every step, one strike right after another, cut into bars, and the tick each step starts at. The last
 * note of a key lasts to the next beat, and that of the whole lap to the end of its bar.
 */
function layOut(steps: readonly Step[], thing: DrillThing): { bars: Beat[][]; starts: number[]; end: number } {
  const slot = slotOf(thing);
  const bars: Beat[][] = [];
  const starts: number[] = [];
  let tick = 0;
  steps.forEach((step, s) => {
    starts.push(tick);
    const strikes = thing.kind === "chord" ? step.strikes.flatMap((strike) => Array.from({ length: thing.pace }, () => strike)) : step.strikes;
    strikes.forEach((strike, i) => {
      const upTo = i < strikes.length - 1 || !step.last ? slot : s === steps.length - 1 ? BAR : BEAT;
      const until = Math.ceil((tick + slot) / upTo) * upTo;
      (bars[Math.floor(tick / BAR)] ??= []).push({
        tick: tick % BAR,
        duration: until - tick,
        notes: strike.map((p) => noteOf(p, i === 0)),
        rest: false,
        ...(strike.length > 1 ? { strum: { dir: "down" as const, spread: 0 } } : {}),
      });
      tick = until;
    });
  });
  return { bars, starts, end: tick };
}

function scoreOf(title: string, inst: Instrument, bars: readonly Beat[][], recipe: DrillRecipe): Score {
  return {
    title,
    tracks: [{ id: TRACK, name: "Drill", instrument: inst, bars: bars.map((voice) => ({ voices: [voice] })), isPercussion: false }],
    masterBars: bars.map((_, b) => ({ timeSig: [4, 4], tempoChanges: b === 0 ? [{ tick: 0, bpm: recipe.bpm }] : [], ...(b === 0 ? { key: { tonic: recipe.start, mode: recipe.mode } } : {}) })),
    source: { kind: "generated", generator: "events" },
  };
}

const qualityWords = (quality: string): string => {
  const words = QUALITIES.find((q) => q.value === quality)?.label ?? quality;
  // A symbol stays as it is: M7 is another chord than m7.
  return /^[a-z]{2}/.test(words) ? `${words.slice(0, 1).toUpperCase()}${words.slice(1)}` : words;
};

/** The strings by name, the lowest first; the outer two are told apart when they are the same note. */
export function stringNames(inst: Instrument): { value: number; label: string }[] {
  const names = inst.tuning.map((midi) => noteText(FLATS[(midi + inst.capo) % 12] as NoteName));
  const last = names.length - 1;
  const twins = names[0] === names[last];
  return names.map((name, i) => ({ value: i + 1, label: twins && i === 0 ? `High ${name}` : twins && i === last ? `Low ${name}` : name })).reverse();
}

const SHAPE_WORDS: Readonly<Record<DrillChordShape, string>> = { E: "root on the 6th string", A: "root on the 5th string", near: "nearest shapes", up: "up the neck" };

function whatOf(recipe: DrillRecipe, scaleLabel?: string): string {
  const { thing } = recipe;
  switch (thing.kind) {
    case "note": {
      if (thing.string === undefined) return "Every note up the neck";
      const inst = instrumentOf(recipe.tuning, recipe.capo);
      const name = inst === undefined ? undefined : stringNames(inst).find((s) => s.value === thing.string)?.label;
      return name === undefined ? "Notes on one string" : `Notes on the ${name.replace(/^High|^Low/, (w) => w.toLowerCase())} string`;
    }
    case "chord":
      return `${thing.turn === true && thing.shape !== "near" ? `${String(TURNS[thing.shape].length)} kinds of chord` : `${qualityWords(thing.quality)} chords`}, ${SHAPE_WORDS[thing.shape]}`;
    case "arpeggio":
      return `${qualityWords(thing.quality)} arpeggios, ${thing.shape === UP ? "up the neck" : `${thing.shape} shape`}`;
    case "lick":
      return "Blues lick";
    case "scale":
      return `${Object.hasOwn(SCALES, thing.scale) ? scaleWords(thing.scale) : thing.scale}${scaleLabel === undefined ? "" : `, ${scaleLabel}`}`;
  }
}

/** What a drill is called: what moves, the order and where it starts. */
export const drillTitle = (recipe: DrillRecipe, scaleLabel?: string): string => `${whatOf(recipe, scaleLabel)}, ${ORDER_WORDS[recipe.order]} from ${noteText(recipe.start)}`;

/**
 * The drill as one piece: the twelve keys in order, and then round again. Refused, in words that say what to choose
 * instead, when something in it cannot be made: a tuning the app cannot use, a chord with no such shape, a scale with no
 * such position.
 */
export function drillMade(recipe: DrillRecipe, title?: string): Made<Drilled> {
  const inst = instrumentOf(recipe.tuning, recipe.capo);
  if (inst === undefined) return no("no-instrument", "This was made for a tuning the app cannot use.");
  const { thing } = recipe;
  const keys = drillKeys(recipe.order, recipe.start);
  let label: string | undefined;
  let made: Made<Step[]>;
  if (thing.kind === "note") made = noteSteps(recipe, thing.string, inst, keys);
  else if (thing.kind === "chord") made = chordSteps(recipe, thing, inst, keys);
  else if (thing.kind === "arpeggio") made = arpeggioSteps(recipe, thing, inst, keys);
  else if (thing.kind === "lick") made = lickSteps(recipe, inst, keys);
  else {
    const scale = scaleSteps(recipe, thing, inst, keys);
    if (!scale.ok) return scale;
    label = scale.value.label;
    made = { ok: true, value: scale.value.steps };
  }
  if (!made.ok) return made;
  const steps = made.value;
  const named = title ?? drillTitle(recipe, label);
  const { bars, starts, end } = layOut(steps, thing);

  const track = (): LensSegment[] => steps.map((step, i) => ({ startTick: starts[i] as number, endTick: starts[i + 1] ?? end, lens: step.lens, title: step.name, pinned: true }));
  const prepared = preparePiece(scoreOf(named, inst, bars, recipe), TRACK, { key: { tonic: recipe.start, mode: recipe.mode }, track });
  if (!prepared.ok) return no("not-playable", "This could not be made ready to play. Try other settings.");
  const frets = steps.flatMap((step) => step.cells.map((c) => c.fret));
  lit.set(prepared.value, {
    cells: steps.map((step) => new Set(step.cells.map(cellOf))),
    frets: { loFret: Math.max(0, Math.min(...frets) - 2), hiFret: Math.min(inst.frets, Math.max(12, ...frets) + (frets.includes(TOP_FRET) ? 0 : 1)) },
    // Two notes all over the neck at once are hard to tell apart: the next one shows when it is about to come.
    nextIn: thing.kind === "note" && thing.string === undefined ? 4 * slotOf(thing) : null,
  });
  return {
    ok: true,
    value: {
      piece: prepared.value,
      title: named,
      keys: steps.map((s) => s.name),
      diagrams: steps.flatMap((step) => step.diagram ?? []),
      where: steps.flatMap((step) => step.where ?? []),
    },
  };
}

/** The drill as a piece to play, as the library and the player take it. */
export function drillPiece(recipe: DrillRecipe, title: string): Made {
  const made = drillMade(recipe, title);
  return made.ok ? { ok: true, value: made.value.piece } : made;
}

const cellOf = ({ string, fret }: { string: number; fret: number }): string => `${String(string)}/${String(fret)}`;

/** What is lit in each step of a drill, the frets all of them are on, and how many ticks before its end the next one shows (`null` for all along), by its piece. */
const lit = new WeakMap<PreparedPiece, { cells: readonly ReadonlySet<string>[]; frets: FretWindow; nextIn: number | null }>();

/** The frets a drill through the keys is played on, from its first key to its last; `undefined` for any other piece. */
export const keyFrets = (piece: PreparedPiece): FretWindow | undefined => lit.get(piece)?.frets;

/**
 * The frame of a drill with the shape of its key, and with the next key's as its `dimmed` markers; after the last key the
 * first comes round again. A place both have belongs to the key that sounds. A piece that is not a drill comes back as it was.
 */
export function withNextKey(piece: PreparedPiece, frame: FretboardFrame): FretboardFrame {
  const { track, resolved } = piece;
  const drill = lit.get(piece);
  const cells = drill?.cells;
  if (cells === undefined || track.length < 2) return frame;
  const at = Math.max(0, frame.segment);
  const after = (at + 1) % track.length;
  const now = cells[at];
  const then = cells[after];
  const next = resolved[after];
  if (now === undefined || then === undefined || next === undefined) return frame;
  const taken = new Set(frame.active.map(cellOf));
  const early = drill?.nextIn != null && frame.tick < (track[at]?.endTick ?? 0) - drill.nextIn;
  return {
    ...frame,
    context: frame.context.filter((m) => m.tier !== "dimmed" && now.has(cellOf(m))),
    // The first notes of the next key are among its places.
    upcoming: frame.upcoming.filter((m) => now.has(cellOf(m))),
    visiting: frame.visiting.filter((m) => now.has(cellOf(m))),
    dimmed: early ? [] : next.filter((m) => m.tier !== "dimmed" && then.has(cellOf(m)) && !now.has(cellOf(m)) && !taken.has(cellOf(m))).map((m) => ({ ...m, tier: "dimmed" as const })),
  };
}
