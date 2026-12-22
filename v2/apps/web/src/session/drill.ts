/**
 * A drill through the keys (ledger J70): one thing, a note everywhere on the neck, a chord, an arpeggio or a position
 * of a scale, moved through twelve keys in fourths, fifths or half steps, a few bars each. It is made as one piece,
 * like an exercise or a progression, from what the engine gives: `noteMap`, `voicings`, `arpeggioShapes`, `positions`
 * and the strumming generator. Each key is one segment of the piece's lens track, so the neck shows the notes of the
 * key that sounds, and the key that comes next can be shown faintly before it does ({@link withNextKey}).
 */

import type { ArpeggioQualityId, CameraPolicy, ChordSymbol, FretboardFrame, Instrument, Lens, LensSegment, NoteName, Timeline, Note } from "@gt/contracts";
import type { Beat, Score } from "@gt/contracts";
import { arpeggioShapes, noteMap, positions, sweepOrder } from "@gt/fretboard";
import { CHORDS, SCALES, pc } from "@gt/theory";
import { instrumentOf } from "./core";
import { PRESETS, no, progressionRecipe, progressionScore, voiceChords, type Made } from "./make";
import { QUALITIES, chordText, noteText } from "./music";
import { preparePiece } from "./piece";
import type { PreparedPiece } from "./host/protocol";
import type { DrillOrder, DrillSystem, DrillThing } from "./types";
import type { DrillRecipe } from "./storage/types";

/** The generators give their one track this id. */
const TRACK = "track-1";
const BAR = 3840;

/** How many beats before a key ends the next one starts to show. */
export const NEXT_KEY_BEATS = 2;

/** The rhythms a drill may use, slowest first: notes to a bar. */
const RHYTHMS = [
  { id: "eighths", slots: 8 },
  { id: "triplets", slots: 12 },
  { id: "sixteenths", slots: 16 },
] as const;

/** How the notes of a key are played: eighths, triplets or sixteenths. `null` for a chord, which is strummed. */
export type DrillRhythm = (typeof RHYTHMS)[number]["id"];

/** A drill as made. */
export interface Drilled {
  piece: PreparedPiece;
  /** What it is called. */
  title: string;
  /** Each key as it is named large: "G" for a note or a position, "G7" for a chord or an arpeggio. One lap, in the order played. */
  keys: readonly string[];
  /** How the notes of a key are played, `null` for a chord. */
  rhythm: DrillRhythm | null;
  /** True when each key's notes go up and back down, false when they only go up (or are strummed). */
  upAndBack: boolean;
  /** The camera the drill needs: the whole neck for one note, `null` for the player's own choice. */
  camera: CameraPolicy | null;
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
const ORDER_WORDS: Readonly<Record<DrillOrder, string>> = { fourths: "in fourths", fifths: "in fifths", "half-steps": "in half steps" };

/**
 * The twelve keys from `start`, each a fourth, a fifth or a half step above the one before. The first is spelled as
 * given; the rest the usual way: flats (Bb, Eb, Ab, Db, Gb), except F sharp in fifths, where the circle goes on in sharps.
 */
export function drillKeys(order: DrillOrder, start: NoteName): NoteName[] {
  const first = pc(start);
  return Array.from({ length: 12 }, (_, i) => {
    if (i === 0) return start;
    const p = (first + STEPS[order] * i) % 12;
    return order === "fifths" && p === 6 ? { letter: "F", accidental: 1 } : (FLATS[p] as NoteName);
  });
}

/** One place on the neck. */
interface Place {
  string: number;
  fret: number;
  midi: number;
}

/** What one key is made of: its name, the lens that shows it and the notes played in it (none for a chord, which is strummed). */
interface Step {
  name: string;
  lens: Lens;
  /** The ways to play its notes, the fuller first: up and back, then up. */
  figures: readonly (readonly Place[])[];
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

/** The frets a shape or voicing spans, with a fret each side so that its neighbours show. */
function windowOf(inst: Instrument, frets: readonly number[]): { system: "window"; loFret: number; hiFret: number } {
  return { system: "window", loFret: Math.max(0, Math.min(...frets) - 1), hiFret: Math.min(inst.frets, Math.max(...frets) + 1) };
}

const averageFret = (notes: readonly { fret: number }[]): number => notes.reduce((sum, n) => sum + n.fret, 0) / Math.max(1, notes.length);

function noteSteps(recipe: DrillRecipe, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  const steps: Step[] = [];
  for (const tonic of keys) {
    const found = noteMap(inst, [pc(tonic)]);
    const places = found.ok ? found.value.map((n) => placeOf(inst, n.string, n.fret)).sort(byPitch) : [];
    if (places.length === 0) return no("no-places", `${noteText(tonic)} has no place on this neck. Choose another note to start on.`);
    const hidden = SCALES[recipe.mode].intervals.filter((i) => i !== 0);
    steps.push({ name: noteText(tonic), lens: lensOf({ tonic, mode: recipe.mode }, { hiddenDegrees: hidden }), figures: [places] });
  }
  return { ok: true, value: steps };
}

function arpeggioSteps(recipe: DrillRecipe, thing: Extract<DrillThing, { kind: "arpeggio" }>, inst: Instrument, keys: readonly NoteName[]): Made<Step[]> {
  const steps: Step[] = [];
  let near: number | undefined;
  for (const root of keys) {
    const chord: ChordSymbol = { root, quality: thing.quality };
    const shapes = arpeggioShapes(inst, root, thing.quality as ArpeggioQualityId);
    if (!shapes.ok || shapes.value.length === 0) {
      return no("no-arpeggio", `${chordText(chord)} has no arpeggio shape on this neck. Choose major, minor, 7, minor 7, major 7, diminished, augmented, half diminished or diminished 7.`);
    }
    // The shape nearest the last key's, so the drill stays in one part of the neck; the first key takes the lowest.
    const pick = [...shapes.value].sort((a, b) => Math.abs(averageFret(a.notes) - (near ?? 0)) - Math.abs(averageFret(b.notes) - (near ?? 0)))[0];
    if (pick === undefined) return no("no-arpeggio", `${chordText(chord)} has no arpeggio shape on this neck. Choose another kind of arpeggio.`);
    near = averageFret(pick.notes);
    const up = pick.notes.map((n) => placeOf(inst, n.string, n.fret));
    const back = sweepOrder(pick).map((n) => placeOf(inst, n.string, n.fret));
    steps.push({
      name: chordText(chord),
      lens: lensOf({ tonic: root, mode: recipe.mode }, { chord, degreesRelativeTo: "chord", position: windowOf(inst, pick.notes.map((n) => n.fret)) }),
      figures: [back, up],
    });
  }
  return { ok: true, value: steps };
}

const SYSTEM_WORDS: Readonly<Record<DrillSystem, string>> = { box: "five boxes", "3nps": "three notes a string", caged: "CAGED shapes" };

function scaleSteps(recipe: DrillRecipe, thing: Extract<DrillThing, { kind: "scale" }>, inst: Instrument, keys: readonly NoteName[]): Made<{ steps: Step[]; label: string }> {
  if (!Object.hasOwn(SCALES, thing.scale)) return no("no-scale", "The app does not know that scale. Choose another.");
  const name = SCALES[thing.scale].name;
  const steps: Step[] = [];
  let label = "";
  for (const tonic of keys) {
    const all = positions(inst, tonic, thing.scale, thing.system);
    if (!all.ok) return no("no-positions", `${name} has no ${SYSTEM_WORDS[thing.system]} to practice. Choose another way to cut the neck, or another scale.`);
    const at = all.value.find((p) => p.id === thing.position);
    if (at === undefined) {
      return no("no-position", `${name} in ${SYSTEM_WORDS[thing.system]} has no position "${thing.position}". Choose one of ${all.value.map((p) => p.label).join(", ")}.`);
    }
    label = at.label;
    const places = at.notes.map((n) => placeOf(inst, n.string, n.fret)).sort(byPitch);
    // The scale as the exercises play it: a pitch that is on two strings once, on the lower.
    const notes = places.filter((p, i) => places[i - 1]?.midi !== p.midi);
    if (notes.length === 0) return no("no-places", `${name} has nothing to play there. Choose another position.`);
    steps.push({
      name: noteText(tonic),
      lens: lensOf({ tonic, mode: recipe.mode }, { scale: thing.scale, position: { system: thing.system, id: at.id } }),
      figures: [[...notes, ...notes.slice(0, -1).reverse()], notes],
    });
  }
  return { ok: true, value: { steps, label } };
}

/** The notes of every key laid out in bars: the slowest rhythm in which every key fits its bars, the fuller way to play them first. */
function layOut(steps: readonly Step[], bars: number): { figure: number; rhythm: (typeof RHYTHMS)[number]; length: number } | undefined {
  const ways = Math.min(...steps.map((s) => s.figures.length));
  for (let figure = 0; figure < ways; figure++) {
    for (const rhythm of RHYTHMS) {
      const length = Math.max(...steps.map((s) => Math.ceil((s.figures[figure]?.length ?? 0) / rhythm.slots)));
      if (length >= 1 && length <= bars) return { figure, rhythm, length };
    }
  }
  return undefined;
}

const restOf = (tick: number, duration: number): Beat => ({ tick, duration, notes: [], rest: true });

function noteOf(p: Place, accent: boolean): Note {
  return { string: p.string, fret: p.fret, midi: p.midi, palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: accent ? 1 : 0, tap: false };
}

/**
 * The notes as bars. Each key plays its figure as many whole times as its bars hold, a note a slot, the last held to the
 * end of its bar; a bar or two left over is silent. The first note of each round is accented.
 */
function figureScore(title: string, inst: Instrument, steps: readonly Step[], at: { figure: number; rhythm: (typeof RHYTHMS)[number]; length: number }, bars: number, bpm: number, key: DrillRecipe["start"], mode: DrillRecipe["mode"]): Score {
  const slot = BAR / at.rhythm.slots;
  const rounds = Math.floor(bars / at.length);
  const all: Beat[][] = [];
  for (const step of steps) {
    const figure = step.figures[at.figure] as readonly Place[];
    const barsOf: Beat[][] = Array.from({ length: bars }, () => []);
    for (let r = 0; r < rounds; r++) {
      figure.forEach((p, i) => {
        const bar = r * at.length + Math.floor(i / at.rhythm.slots);
        const tick = (i % at.rhythm.slots) * slot;
        const last = i === figure.length - 1;
        barsOf[bar]?.push({ tick, duration: last ? BAR - tick : slot, notes: [noteOf(p, i === 0)], rest: false });
      });
    }
    for (const beats of barsOf) {
      const filled: Beat[] = [];
      let cursor = 0;
      for (const beat of beats) {
        if (beat.tick > cursor) filled.push(restOf(cursor, beat.tick - cursor));
        filled.push(beat);
        cursor = beat.tick + beat.duration;
      }
      if (cursor < BAR) filled.push(restOf(cursor, BAR - cursor));
      all.push(filled);
    }
  }
  return {
    title,
    tracks: [{ id: TRACK, name: "Drill", instrument: inst, bars: all.map((voice) => ({ voices: [voice] })), isPercussion: false }],
    masterBars: all.map((_, b) => ({ timeSig: [4, 4], tempoChanges: b === 0 ? [{ tick: 0, bpm }] : [], ...(b === 0 ? { key: { tonic: key, mode } } : {}) })),
    source: { kind: "generated", generator: "events" },
  };
}

const qualityWords = (quality: string): string => {
  const words = QUALITIES.find((q) => q.value === quality)?.label ?? quality;
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
};

/** What a drill is called: what moves, the order and where it starts. */
export function drillTitle(recipe: DrillRecipe, scaleLabel?: string): string {
  const { thing } = recipe;
  const what =
    thing.kind === "note"
      ? "One note everywhere"
      : thing.kind === "chord"
        ? `${qualityWords(thing.quality)} chords`
        : thing.kind === "arpeggio"
          ? `${qualityWords(thing.quality)} arpeggios`
          : `${Object.hasOwn(SCALES, thing.scale) ? SCALES[thing.scale].name : thing.scale}${scaleLabel === undefined ? "" : `, ${scaleLabel.toLowerCase()}`}`;
  return `${what}, ${ORDER_WORDS[recipe.order]} from ${noteText(recipe.start)}`;
}

/**
 * The drill as one piece: twelve keys of `bars` bars each, in order, and then round again. Refused, in words that say
 * what to choose instead, when something in it cannot be made: a tuning the app cannot use, a chord with no voicing, a
 * scale with no such position, or more notes in a key than its bars hold.
 */
export function drillMade(recipe: DrillRecipe, title?: string): Made<Drilled> {
  const inst = instrumentOf(recipe.tuning, recipe.capo);
  if (inst === undefined) return no("no-instrument", "This was made for a tuning the app cannot use.");
  const { thing, bars } = recipe;
  const keys = drillKeys(recipe.order, recipe.start);
  const key = { tonic: recipe.start, mode: recipe.mode };
  let label: string | undefined;
  let steps: Step[];
  let score: Score;
  let at: ReturnType<typeof layOut> | undefined;

  if (thing.kind === "chord") {
    if (!Object.hasOwn(CHORDS, thing.quality)) return no("no-chord", "The app does not know that kind of chord. Choose another.");
    const chords = keys.map((root): ChordSymbol => ({ root, quality: thing.quality }));
    // One voicing a key, each chosen for the shortest way from the one before, and from the last back to the first.
    const picks = voiceChords(inst, chords.map((chord) => ({ chord, voicing: null })));
    const bad = picks.find((p) => p.pick < 0);
    if (bad !== undefined) return no("no-voicing", `${chordText(bad.chord)} cannot be played in this tuning. Choose another kind of chord.`);
    const preset = PRESETS.find((p) => p.id === "S03") ?? PRESETS[0];
    if (preset === undefined) return no("no-pattern", "There is no strumming pattern to play the chords in.");
    const recipeOf = progressionRecipe(key, chords.map((chord) => ({ chord, bars })), picks, { patternId: preset.id, bpm: recipe.bpm }, inst);
    const made = progressionScore(recipeOf, title ?? drillTitle(recipe));
    if (!made.ok) return made;
    score = made.value;
    steps = chords.map((chord, i) => {
      const voicing = picks[i]?.options[picks[i]?.pick ?? 0];
      const frets = (voicing?.frets ?? []).filter((f): f is number => f !== null);
      return {
        name: chordText(chord),
        lens: lensOf({ tonic: chord.root, mode: recipe.mode }, { chord, degreesRelativeTo: "chord", position: windowOf(inst, frets.length === 0 ? [0] : frets) }),
        figures: [],
      };
    });
  } else {
    const made =
      thing.kind === "note"
        ? noteSteps(recipe, inst, keys)
        : thing.kind === "arpeggio"
          ? arpeggioSteps(recipe, thing, inst, keys)
          : (() => {
              const r = scaleSteps(recipe, thing, inst, keys);
              if (r.ok) label = r.value.label;
              return r.ok ? ({ ok: true, value: r.value.steps } as const) : r;
            })();
    if (!made.ok) return made;
    steps = made.value;
    at = layOut(steps, bars);
    if (at === undefined) {
      return no(
        "too-many-notes",
        bars === 4
          ? "There are too many notes in a key for four bars. Choose a chord or an arpeggio, or another position."
          : `There are too many notes in a key for ${bars === 1 ? "one bar" : "two bars"}. Choose ${bars === 1 ? "2 or 4 bars" : "4 bars"} a key.`,
      );
    }
    score = figureScore(title ?? drillTitle(recipe, label), inst, steps, at, bars, recipe.bpm, recipe.start, recipe.mode);
  }

  const track = (timeline: Timeline): LensSegment[] =>
    steps.map((step, i) => ({
      startTick: timeline.bars[i * bars]?.startTick ?? 0,
      endTick: timeline.bars[(i + 1) * bars - 1]?.endTick ?? timeline.endTick,
      lens: step.lens,
      title: step.name,
      pinned: true,
    }));
  const prepared = preparePiece(score, TRACK, { key, track });
  if (!prepared.ok) return no("not-playable", "This could not be made ready to play. Try other settings.");
  const upAndBack = at !== undefined && at.figure === 0 && (steps[0]?.figures.length ?? 0) > 1;
  return {
    ok: true,
    value: {
      piece: prepared.value,
      title: title ?? drillTitle(recipe, label),
      keys: steps.map((s) => s.name),
      rhythm: at === undefined ? null : at.rhythm.id,
      upAndBack,
      camera: thing.kind === "note" ? "full" : null,
    },
  };
}

/** The drill as a piece to play, as the library and the player take it. */
export function drillPiece(recipe: DrillRecipe, title: string): Made {
  const made = drillMade(recipe, title);
  return made.ok ? { ok: true, value: made.value.piece } : made;
}

/**
 * The frame with the next key's notes shown faintly, in the last {@link NEXT_KEY_BEATS} beats of a key. After the last
 * key the first comes round again. Any other moment, and any piece that is not a drill, comes back as it was.
 */
export function withNextKey(piece: PreparedPiece, frame: FretboardFrame): FretboardFrame {
  const { track, resolved, timeline } = piece;
  const here = track[frame.segment];
  if (here === undefined || track.length < 2 || frame.tick < 0) return frame;
  if (frame.tick < here.endTick - NEXT_KEY_BEATS * timeline.ppq || frame.tick >= here.endTick) return frame;
  const next = resolved[(frame.segment + 1) % track.length];
  if (next === undefined) return frame;
  return { ...frame, dimmed: faint(next) };
}

const faints = new WeakMap<object, FretboardFrame["dimmed"]>();

/** The markers of a key as the faint tier, made once for each. */
function faint(markers: FretboardFrame["context"]): FretboardFrame["dimmed"] {
  let out = faints.get(markers);
  if (out === undefined) {
    out = markers.map((m) => ({ ...m, tier: "dimmed" as const }));
    faints.set(markers, out);
  }
  return out;
}
