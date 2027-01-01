/** What the Jam page plays over: the chords of a key, the scale over them, and where on the neck both of them are. Pure. */

import type { ChordSymbol, Instrument, Key, NoteName, PitchClass, ProgressionPreset, ScaleId, TriadQualityId, TriadVoicing } from "@gt/contracts";
import { noteAt, positions, triadVoicings } from "@gt/fretboard";
import { CHORDS, PROGRESSION_PRESETS, SCALES, pc, resolvePreset, romanNumeral, spellChord } from "@gt/theory";
import { chordDegrees, chordText, isTriad, noteAtDegree, noteText, usualRoot } from "./music";
import type { JamLand, JamMove, JamNames, JamNote, JamShow, JamSpot, JamStyle } from "./types";

/** The progressions to choose from in each style, in a minor key and in a major one, a bar to a chord. */
const POP = { minor: ["minor-rock-loop", "minor-climb", "minor-circle"], major: ["four-chord-pop", "fifties", "three-chord"] };
const PROGRESSIONS: Readonly<Record<JamStyle, Readonly<Record<"minor" | "major", readonly string[]>>>> = {
  ballad: POP,
  rock: POP,
  shuffle: { minor: ["minor-blues"], major: ["twelve-bar-blues", "twelve-bar-quick-change"] },
  funk: { minor: ["dorian-vamp"], major: ["mixolydian-vamp"] },
};
/** How many bars each chord of a vamp has, where it is not one. */
const BARS: Readonly<Record<string, readonly number[]>> = { "dorian-vamp": [2, 2], "mixolydian-vamp": [1, 1, 2], "funk-bridge": [1, 1, 2] };

const SEVENTHS = (n: number): "7"[] => Array.from({ length: n }, () => "7");
/** The bridges, which are only heard here. That of a song and of a funk is in a minor key of its own; that of a blues stays in the key and goes over the fourth chord. */
const BRIDGES: Readonly<Record<"song" | "funk" | "blues" | "minorBlues", ProgressionPreset>> = {
  song: { id: "song-bridge", name: "Bridge", degrees: [{ degree: 6, accidental: -1 }, { degree: 3, accidental: -1 }, { degree: 1 }, { degree: 7, accidental: -1 }], qualities: ["maj", "maj", "m", "maj"] },
  funk: { id: "funk-bridge", name: "Bridge", degrees: [{ degree: 1 }, { degree: 3, accidental: -1 }, { degree: 4 }], qualities: ["m7", "maj", "7"] },
  blues: { id: "blues-bridge", name: "Bridge", degrees: [4, 4, 1, 1, 4, 4, 2, 5].map((degree) => ({ degree: degree as 1 | 2 | 4 | 5 })), qualities: SEVENTHS(8) },
  minorBlues: {
    id: "minor-blues-bridge",
    name: "Bridge",
    degrees: [{ degree: 4 }, { degree: 4 }, { degree: 1 }, { degree: 1 }, { degree: 4 }, { degree: 4 }, { degree: 6, accidental: -1 }, { degree: 5 }],
    qualities: ["m7", "m7", "m7", "m7", "m7", "m7", "7", "7"],
  },
};
/** Names that are shorter here, where the other ones of the style are beside them. */
const SHORT_NAMES: Readonly<Record<string, string>> = { "twelve-bar-quick-change": "Quick change" };

/** The highest fret the page shows. */
export const JAM_FRETS = 15;
/** Two notes this many frets apart on a string are a step from each other. */
const STEP = 2;

export const isMinorKey = (key: Key): boolean => SCALES[key.mode].intervals.includes(3);

/** The progressions of a style in a key, the first one the one it opens on. */
export function jamProgressions(style: JamStyle, minor: boolean): { value: string; label: string }[] {
  return PROGRESSIONS[style][minor ? "minor" : "major"].flatMap((id) => {
    const preset = PROGRESSION_PRESETS.find((p) => p.id === id);
    return preset === undefined ? [] : [{ value: id, label: SHORT_NAMES[id] ?? preset.name.replace(/ \([^)]*\)$/, "") }];
  });
}

/** A note of a chord or a scale, by its name and by its number there: the root of a chord is R. */
export interface Tone {
  pitch: number;
  name: string;
  step: string;
}

export interface JamChord {
  symbol: ChordSymbol;
  name: string;
  numeral: string;
  /** The root first. */
  tones: readonly Tone[];
}

export interface JamSong {
  key: Key;
  chords: readonly JamChord[];
  scale: { id: ScaleId; name: string; tones: readonly Tone[] };
}

const tone = (note: NoteName, step: string): Tone => ({ pitch: pc(note), name: noteText(note), step });

/** The chords of a progression in a key, and its pentatonic over them. */
export function jamSong(style: JamStyle, key: Key, progression: string): JamSong {
  const minor = isMinorKey(key);
  const ids = jamProgressions(style, minor).map((p) => p.value);
  return songOf(style, key, PROGRESSION_PRESETS.find((p) => p.id === (ids.includes(progression) ? progression : ids[0])));
}

/** The bridge of a song in a key. From a minor key it goes up a fourth, and from a major one to the minor key on the same root: the scale is another one there. */
export function jamBridge(style: JamStyle, key: Key): JamSong {
  const minor = isMinorKey(key);
  if (style === "shuffle") return songOf(style, key, minor ? BRIDGES.minorBlues : BRIDGES.blues);
  const tonic = usualRoot(((pc(key.tonic) + (minor ? 5 : 0)) % 12) as PitchClass, true).note;
  return songOf(style, { tonic, mode: "aeolian" }, style === "funk" ? BRIDGES.funk : BRIDGES.song);
}

function songOf(style: JamStyle, key: Key, preset: ProgressionPreset | undefined): JamSong {
  const minor = isMinorKey(key);
  const resolved = preset === undefined ? undefined : resolvePreset(preset, key);
  const bars = BARS[preset?.id ?? ""];
  if (resolved?.ok !== true) throw new Error("jam: a progression of the page has no chords in this key");
  const symbols = resolved.value.flatMap((symbol, i) => Array.from({ length: bars?.[i] ?? 1 }, () => symbol));
  const chords = symbols.map((symbol): JamChord => {
    const spelled = spellChord(symbol.root, CHORDS[symbol.quality]);
    const degrees = chordDegrees(symbol.quality);
    return {
      symbol,
      name: chordText(symbol),
      numeral: romanNumeral(key, symbol).text,
      tones: spelled.ok ? spelled.value.map((note, i) => tone(note, i === 0 ? "R" : (degrees[i] ?? ""))) : [],
    };
  });
  // A blues is played with the minor one over major chords too: that is its sound.
  const dark = minor || style === "shuffle";
  const id: ScaleId = dark ? "minor-pentatonic" : "major-pentatonic";
  const steps = dark ? ["1", "b3", "4", "5", "b7"] : ["1", "2", "3", "5", "6"];
  return {
    key,
    chords,
    scale: { id, name: `${noteText(key.tonic)} ${dark ? "minor" : "major"} pentatonic`, tones: steps.map((step) => tone(noteAtDegree(key, step), step)) },
  };
}

/** A box of the scale on an instrument. */
export interface JamBox {
  from: number;
  to: number;
  notes: readonly JamSpot[];
}

/** The boxes of the scale, the first one first; none on strings that it cannot be laid out on. */
export function jamBoxes(inst: Instrument, song: JamSong): JamBox[] {
  const found = positions(inst, song.key.tonic, song.scale.id, "box");
  if (!found.ok) return [];
  return found.value.map(({ loFret, hiFret, notes }) => ({ from: loFret, to: hiFret, notes: notes.map(({ string, fret }) => ({ string, fret })) }));
}

/** The box that is nearest to where the hand is, an octave up or down where that is nearer, and its number from 1. */
export function jamBoxNear(inst: Instrument, boxes: readonly JamBox[], hand: JamBox): { box: JamBox; number: number } | undefined {
  const top = Math.min(JAM_FRETS, inst.frets);
  const away = ({ box }: { box: JamBox }): number => Math.abs(box.from + box.to - hand.from - hand.to);
  return boxes
    .flatMap((box, i) =>
      [0, -12, 12].flatMap((by) => (box.from + by < 0 || (by !== 0 && box.to + by > top) ? [] : [{ number: i + 1, box: by === 0 ? box : { from: box.from + by, to: box.to + by, notes: box.notes.map((n) => ({ string: n.string, fret: n.fret + by })) } }])),
    )
    .sort((a, b) => away(a) - away(b))[0];
}

const same = (a: JamSpot, b: JamSpot): boolean => a.string === b.string && a.fret === b.fret;

interface Found extends JamSpot {
  tone: Tone;
}

/** The pitch at a place, or `undefined` off the neck. */
export function pitchAt(inst: Instrument, string: number, fret: number): number | undefined {
  const r = noteAt(inst, string, fret);
  return r.ok ? r.value : undefined;
}

/** The notes of a chord in a box: those the scale has there, and the ones it has not, within the same frets. Each pitch once. */
export function chordIn(inst: Instrument, chord: JamChord, box: JamBox): Found[] {
  const out: Found[] = [];
  const pitches = new Set<number>();
  const add = (at: JamSpot): void => {
    const midi = pitchAt(inst, at.string, at.fret);
    const found = midi === undefined || pitches.has(midi) ? undefined : chord.tones.find((t) => t.pitch === midi % 12);
    if (midi === undefined || found === undefined) return;
    pitches.add(midi);
    out.push({ ...at, tone: found });
  };
  for (const at of box.notes) add(at);
  for (let string = inst.tuning.length; string >= 1; string--) for (let fret = box.from; fret <= box.to; fret++) add({ string, fret });
  return out;
}

const middle = (notes: readonly JamSpot[]): number => notes.reduce((sum, n) => sum + n.fret, 0) / Math.max(1, notes.length);

/** The triad a chord is made on: that of a seventh chord is what is left without the seventh. */
const triadOf = (quality: ChordSymbol["quality"]): TriadQualityId | null => (isTriad(quality) ? quality : quality === "7" ? "maj" : quality === "m7" ? "m" : null);

/** The triad on the three thinnest strings that is nearest to a fret. */
function triadNear(inst: Instrument, chord: JamChord, fret: number): Found[] {
  const { root } = chord.symbol;
  const quality = triadOf(chord.symbol.quality);
  if (quality === null) return [];
  const all = triadVoicings(inst, root, quality, [3, 2, 1], Math.min(JAM_FRETS, inst.frets));
  if (!all.ok) return [];
  const away = (v: TriadVoicing): number => Math.abs(middle(v.notes) - fret);
  const best = [...all.value].sort((a, b) => away(a) - away(b))[0];
  return (best?.notes ?? []).flatMap(({ string, fret: at, midi }) => {
    const found = chord.tones.find((t) => t.pitch === midi % 12);
    return found === undefined ? [] : [{ string, fret: at, tone: found }];
  });
}

export interface JamLook {
  show: JamShow;
  land: JamLand;
  names: JamNames;
}

export interface JamPicture {
  /** What sounds well now, the least important first. */
  notes: readonly JamNote[];
  /** The scale on the rest of the neck. */
  elsewhere: readonly JamSpot[];
  /** Where to land on the next chord. */
  goals: readonly (JamSpot & { label: string; held: boolean })[];
  /** The step that leads to a goal from a note of now, where there is one. */
  moves: readonly JamMove[];
}

/** The neck over a chord, and where to land on the next one where there is one to show. */
export function jamPicture(inst: Instrument, song: JamSong, box: JamBox, now: JamChord, next: JamChord | null, look: JamLook): JamPicture {
  const triads = look.show === "triads";
  const nameOf = (t: Tone): string => (look.names === "notes" ? t.name : t.step);
  const here = triads ? triadNear(inst, now, (box.from + box.to) / 2) : chordIn(inst, now, box);
  const then = next === null ? [] : triads ? triadNear(inst, next, here.length === 0 ? (box.from + box.to) / 2 : middle(here)) : chordIn(inst, next, box);

  let goals: Found[] = [];
  const moves: JamMove[] = [];
  if (look.land === "closest") {
    for (const goal of then) {
      if (here.some((n) => same(n, goal))) continue;
      const from = here.filter((n) => n.string === goal.string && Math.abs(n.fret - goal.fret) <= STEP).sort((a, b) => Math.abs(a.fret - goal.fret) - Math.abs(b.fret - goal.fret))[0];
      if (from === undefined) continue;
      goals.push(goal);
      moves.push({ from: { string: from.string, fret: from.fret }, to: { string: goal.string, fret: goal.fret } });
    }
  } else if (look.land === "third") goals = then.filter((n) => n.tone.step.endsWith("3"));
  // The root is always a good place to land, also where nothing is a step away.
  if (goals.length === 0) goals = then.filter((n) => n.tone.step === "R");

  const scaleTone = (at: JamSpot): Tone | undefined => {
    const midi = pitchAt(inst, at.string, at.fret);
    return midi === undefined ? undefined : song.scale.tones.find((t) => t.pitch === midi % 12);
  };
  const lit = (at: JamSpot): boolean => here.some((n) => same(n, at)) || goals.some((g) => same(g, at));
  const notes: JamNote[] = [
    ...(triads
      ? then.filter((n) => !lit(n)).map((n): JamNote => ({ string: n.string, fret: n.fret, is: "coming", label: nameOf(n.tone) }))
      : box.notes.filter((n) => !lit(n)).map((n): JamNote => ({ ...n, is: "scale", label: look.names === "notes" ? (scaleTone(n)?.name ?? null) : null }))),
    ...here.map((n): JamNote => ({ string: n.string, fret: n.fret, is: n.tone.step === "R" ? "root" : "chord", label: nameOf(n.tone) })),
  ];
  const elsewhere: JamSpot[] = [];
  for (let string = 1; string <= inst.tuning.length; string++) {
    for (let fret = 0; fret <= Math.min(JAM_FRETS, inst.frets); fret++) {
      const at = { string, fret };
      if (scaleTone(at) !== undefined && !notes.some((n) => same(n, at)) && !goals.some((g) => same(g, at))) elsewhere.push(at);
    }
  }
  return { notes, elsewhere, goals: goals.map((g) => ({ string: g.string, fret: g.fret, label: nameOf(g.tone), held: here.some((n) => same(n, g)) })), moves };
}
