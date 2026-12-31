/** The band behind a progression: a beat, and drums, bass and guitar, each with a level of its own. Pure: practice.ts plays it. */

import type { BackingPlan, ChordSymbol, Groove, Instrument, StrumPattern } from "@gt/contracts";
import { GROOVES, backing, type StrumPreset } from "@gt/generators";
import type { Mix } from "../audio";
import { volumeGain } from "./volume";

export type BandPart = "drums" | "bass" | "guitar";

export interface PartLevel {
  readonly on: boolean;
  /** 0 to 100. It stays while the part is off. */
  readonly level: number;
}

export type Band = Readonly<Record<BandPart, PartLevel>> & {
  /** The beat that was chosen, by its id. A pattern it does not fit is played with another: {@link beatFor}. */
  readonly beat: string;
  /** Whether the click sounds along with the drums. */
  readonly click: boolean;
};

export const BAND_PARTS: readonly { part: BandPart; label: string }[] = [
  { part: "drums", label: "Drums" },
  { part: "bass", label: "Bass" },
  { part: "guitar", label: "Guitar" },
];
export const BAND_STEP = 5;

/** The strumming alone, as loud as it is without a band. */
export const NO_BAND: Band = { beat: "rock", click: false, drums: { on: false, level: 90 }, bass: { on: false, level: 90 }, guitar: { on: true, level: 100 } };

/** Whether anyone plays along with the guitar. */
export const bandPlays = (band: Band): boolean => band.drums.on || band.bass.on;

/** Whether it sounds any different from the strumming alone. */
export const isBand = (band: Band): boolean => bandPlays(band) || !band.guitar.on || band.guitar.level !== NO_BAND.guitar.level;

const compound = ([n, unit]: Groove["meter"]): boolean => unit === 8 && n > 3 && n % 3 === 0;

/**
 * Whether the beat and the pattern can be played together with no off-beat of one beside that of the other: the same
 * meter, a swung beat for swung eighths and for triplets, and a straight one for sixteenths.
 */
function fits(beat: Groove, pattern: StrumPreset): boolean {
  if (beat.meter[0] !== pattern.meter[0] || beat.meter[1] !== pattern.meter[1]) return false;
  if (compound(beat.meter)) return true;
  const swung = beat.swing > 50;
  if (pattern.slotsPerBeat === 2) return pattern.swing > 50 ? swung : true;
  if (pattern.slotsPerBeat === 3) return swung;
  // Swung sixteenths leave the eighths where they are, so only a beat in eighths goes with them.
  return !swung && (pattern.swing > 50 ? beat.slotsPerBeat === 2 : true);
}

export const beatsFor = (pattern: StrumPreset): readonly Groove[] => GROOVES.filter((g) => fits(g, pattern));

/** The beat that is played with a pattern: the chosen one, and the first that fits where that does not. */
export function beatFor(band: Band, pattern: StrumPreset): Groove | undefined {
  const all = beatsFor(pattern);
  return all.find((g) => g.id === band.beat) ?? all[0];
}

/** The swing the strumming takes from the beat; `undefined` leaves the pattern as it is written. */
export function swingWith(band: Band, pattern: StrumPreset): number | undefined {
  return bandPlays(band) && pattern.slotsPerBeat === 2 && !compound(pattern.meter) ? beatFor(band, pattern)?.swing : undefined;
}

/** What the drums and the bass play under the chords, which begin with bar `firstBar` of their round. The guitar is not in it: it is the strumming itself. */
export function bandPlan(band: Band, preset: StrumPreset, chords: readonly { chord: ChordSymbol; bars: number }[], strum: StrumPattern, instrument: Instrument, firstBar = 0): BackingPlan | undefined {
  const beat = beatFor(band, preset);
  if (!bandPlays(band) || beat === undefined) return undefined;
  const { meter } = beat;
  const beats = compound(meter) ? meter[0] / 3 : meter[0];
  const silent = { frets: instrument.tuning.map(() => null), fingers: instrument.tuning.map(() => null), barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated" as const, difficulty: 0 };
  const r = backing({ meter, chords: chords.map((c) => ({ chord: c.chord, beats: c.bars * beats })) }, beat, { strum, voicings: chords.map(() => silent), instrument, seed: 0, played: { firstBar } });
  return r.ok ? { ...r.value, comping: [] } : undefined;
}

/** The drums of the metronome: a beat by its id, or none, and whether the click sounds along with it. */
export interface ClickDrums {
  readonly beat: string | null;
  readonly click: boolean;
}

export const NO_DRUMS: ClickDrums = { beat: null, click: true };

/** The beats for so many clicks in a bar. An eighth of 6/8 is a click. */
export const drumBeats = (beatsPerBar: number): readonly Groove[] => GROOVES.filter((g) => g.meter[0] === beatsPerBar);

/** The beat the metronome plays: the chosen one, the first that fits where that does not, and none where none does. */
export function drumsFor({ beat }: ClickDrums, beatsPerBar: number): Groove | undefined {
  const all = drumBeats(beatsPerBar);
  return beat === null ? undefined : (all.find((g) => g.id === beat) ?? all[0]);
}

/** Two bars of a beat for the metronome to go round: too few for a fill, so that the time stays plain to hear. */
export function drumRound(beat: Groove): BackingPlan | undefined {
  const beats = compound(beat.meter) ? beat.meter[0] / 3 : beat.meter[0];
  const strum: StrumPattern = { meter: beat.meter, slotsPerBeat: 2, swing: 50, bars: [".".repeat(beats * 2)], tripletHand: "alternate" };
  const silent = { frets: [], fingers: [], barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated" as const, difficulty: 0 };
  const r = backing({ meter: beat.meter, chords: [{ chord: { root: { letter: "C", accidental: 0 }, quality: "maj" }, beats: beats * 2 }] }, beat, { strum, voicings: [silent], instrument: { tuning: [], capo: 0, frets: 0 }, seed: 0, played: { firstBar: 0 } });
  return r.ok ? { ...r.value, bass: [] } : undefined;
}

/** Kept drums of the metronome; what makes no sense, or was kept before there were any, gives none. */
export function readDrums(v: unknown): ClickDrums {
  if (!isObject(v) || !GROOVES.some((g) => g.id === v.beat)) return NO_DRUMS;
  return { beat: String(v.beat), click: v.click !== false };
}

const gain = ({ on, level }: PartLevel): number => (on ? volumeGain(level) : 0);
export const mixOf = (band: Band): Mix => ({ drums: gain(band.drums), bass: gain(band.bass), guitar: gain(band.guitar) });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function readPart(v: unknown): PartLevel | undefined {
  if (!isObject(v) || typeof v.on !== "boolean" || typeof v.level !== "number") return undefined;
  return v.level >= 0 && v.level <= 100 ? { on: v.on, level: v.level } : undefined;
}

/** A kept band; `undefined` when it makes no sense. */
export function readBand(v: unknown): Band | undefined {
  if (!isObject(v) || !GROOVES.some((g) => g.id === v.beat)) return undefined;
  const [drums, bass, guitar] = [readPart(v.drums), readPart(v.bass), readPart(v.guitar)];
  if (drums === undefined || bass === undefined || guitar === undefined) return undefined;
  return { beat: String(v.beat), click: v.click === true, drums, bass, guitar };
}
