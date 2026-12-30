/** The progression a player makes on the page of the progressions: its chords, what can be done to them, and the chords and the circle of a key. */

import type { ChordSymbol, Key, ProgressionPreset } from "@gt/contracts";
import { SCALES, harmonise, pc, resolvePreset, scalesForChord, transposeProgression } from "@gt/theory";
import { progressionVM } from "@gt/viewmodels";
import { readKey } from "./keys";
import { TONICS, chordOf, chordText, noteText } from "./music";
import type { CircleWedge } from "./types";

/** The most bars a chord is given by hand, and a progression has. */
export const MAX_BARS = 16;
export const MAX_TOTAL = 64;
const BEATS = 4;
/** Scale suggestions per chord. */
const MAX_SCALES = 4;
const TITLE_CHORDS = 6;

/** The step of each bar of a preset as the key has it: I, IV, V in a major key, i, iv, v in a minor one. None where the key has no chord for one. */
export function presetSteps(preset: ProgressionPreset, key: Key): string[] {
  const resolved = resolvePreset(preset, key);
  return resolved.ok ? progressionVM(key, resolved.value.map((chord) => ({ chord, beats: BEATS })), null).chords.map((c) => c.numeral) : [];
}

/** A preset's name without the steps in its brackets. */
export const presetName = (preset: ProgressionPreset): string => preset.name.replace(/ \([^)]*\)$/, "");

/**
 * A preset's name with the steps in its brackets written as the key has them (UX-12h): "Three-chord rock (i, iv, v)"
 * in a minor key, "(I, IV, V)" in a major one. A name with no steps in brackets stays as it is.
 */
export function presetLabel(preset: ProgressionPreset, key: Key): string {
  const name = presetName(preset);
  const steps = name === preset.name ? [] : presetSteps(preset, key);
  return steps.length === 0 ? preset.name : `${name} (${steps.join(", ")})`;
}

/** The diminished chord on the seventh note of each major round the circle, as it is usually written. */
const SEVENTHS = ["B", "F#", "C#", "G#", "D#", "A#", "F", "C", "G", "D", "A", "E"] as const;

const RINGS = [
  { ring: "major", quality: "maj", word: "major", suffix: "", up: 0 },
  { ring: "minor", quality: "m", word: "minor", suffix: "m", up: 9 },
  { ring: "dim", quality: "dim", word: "diminished", suffix: "°", up: 11 },
] as const;

/**
 * The circle of fifths for a key: 36 places, matched to the chords of the key by pitch and quality, so a mode whose
 * chords are not all on the circle (an augmented one) still lights the ones that are. A chord of the key is written as
 * its chip writes it; every other major and minor as the Key list writes the key it moves to.
 */
export function circleOf(key: Key): CircleWedge[] {
  const chords = harmonise(key.tonic, key.mode, "triad").flatMap((h) => (h.chord === null ? [] : [{ chord: h.chord, numeral: h.numeral.text }]));
  // The twelve tonics of the list go round the circle from C.
  const listed = new Map(TONICS.map((t) => [pc(t.note), t]));
  return RINGS.flatMap(({ ring, quality, word, suffix, up }) =>
    TONICS.map((major, at): CircleWedge => {
      const pitch = (pc(major.note) + up) % 12;
      const found = chords.find((c) => c.chord.quality === quality && pc(c.chord.root) === pitch);
      const usual = listed.get(pitch as ReturnType<typeof pc>);
      const root = found !== undefined ? noteText(found.chord.root) : ring === "dim" ? (SEVENTHS[at] ?? "") : (usual?.label ?? "");
      return {
        ring,
        at,
        text: `${root}${suffix}`,
        words: `${root} ${word}`,
        chord: found === undefined ? null : { name: chordText(found.chord), numeral: found.numeral },
        home: found !== undefined && pitch === pc(key.tonic),
        moveTo: found !== undefined || ring === "dim" || usual === undefined ? null : { tonic: usual.note, mode: ring === "major" ? "ionian" : "aeolian" },
      };
    }),
  );
}

/** The chords of a key, in the order of its steps. */
export const paletteOf = (key: Key): { name: string; numeral: string }[] =>
  harmonise(key.tonic, key.mode, "triad").flatMap((h) => (h.chord === null ? [] : [{ name: chordText(h.chord), numeral: h.numeral.text }]));

/** Scales that fit a chord in a key, best first. */
export function scalesOf(chord: ChordSymbol, key: Key): string[] {
  const names = scalesForChord(chord, key).flatMap((c) => (c.source.kind === "arpeggio" ? [] : [`${noteText(c.root)} ${SCALES[c.source.scale].name}`]));
  return [...new Set(names)].slice(0, MAX_SCALES);
}

/** One box of a progression: a chord for some bars. */
export interface Slot {
  chord: ChordSymbol;
  bars: number;
  /** The shape the player chose, by its place among those of the chord; `null` for the one that comes by itself. */
  voicing: number | null;
}

/** The progression a player made, in the key it is in. */
export interface OwnProgression {
  key: Key;
  slots: readonly Slot[];
}

/** Nothing yet, in a key whose chords are nearly all open ones. */
export const NO_PROGRESSION: OwnProgression = { key: { tonic: { letter: "G", accidental: 0 }, mode: "ionian" }, slots: [] };

/** For chords that are written bar by bar: the same one twice in a row is one box that lasts longer. The player's own boxes stay as they were put. */
export function joined(slots: readonly Slot[]): Slot[] {
  const out: Slot[] = [];
  for (const slot of slots) {
    const last = out.at(-1);
    if (last !== undefined && chordText(last.chord) === chordText(slot.chord)) out[out.length - 1] = { ...last, bars: last.bars + slot.bars };
    else out.push(slot);
  }
  return out;
}

export const totalBars = (slots: readonly { bars: number }[]): number => slots.reduce((sum, s) => sum + s.bars, 0);

/** The slot at `from` put at `to`, among the others. */
export function moved(slots: readonly Slot[], from: number, to: number): Slot[] {
  const slot = slots[from];
  if (slot === undefined) return [...slots];
  const rest = slots.filter((_, i) => i !== from);
  return [...rest.slice(0, to), slot, ...rest.slice(to)];
}

/** The chord on the same step of the other key, with a seventh where it has one; a chord that is not one of its key stays. */
function counterpart(chord: ChordSymbol, from: Key, to: Key): ChordSymbol {
  if (chord.bass !== undefined) return chord;
  for (const level of ["triad", "seventh"] as const) {
    const step = harmonise(from.tonic, from.mode, level).findIndex((h) => h.chord !== null && h.chord.quality === chord.quality && pc(h.chord.root) === pc(chord.root));
    if (step >= 0) return harmonise(to.tonic, to.mode, level)[step]?.chord ?? chord;
  }
  return chord;
}

/**
 * The progression in another key. Another note moves all of its chords, as it moves a common progression; another mode
 * gives each chord of the key its counterpart on the same step (I, V, vi, IV become i, v, VI, iv), and leaves those from
 * outside it. The shapes that were chosen belong to the chords that were there.
 */
export function inKey(own: OwnProgression, key: Key): OwnProgression {
  const by = (((pc(key.tonic) - pc(own.key.tonic)) % 12) + 12) % 12;
  const moved = by === 0 ? own.slots.map((s) => s.chord) : transposeProgression(own.slots.map((s) => s.chord), by, key);
  if (key.mode === own.key.mode && by === 0) return { ...own, key };
  const chords = key.mode === own.key.mode ? moved : moved.map((c) => counterpart(c, { tonic: key.tonic, mode: own.key.mode }, key));
  return { key, slots: own.slots.map((s, i) => ({ chord: chords[i] ?? s.chord, bars: s.bars, voicing: null })) };
}

/** What it is called: its chords, the first few of them. */
export function ownTitle(slots: readonly Slot[]): string {
  const names = slots.map((s) => chordText(s.chord));
  if (names.length === 0) return "Your progression";
  return names.length <= TITLE_CHORDS ? names.join(" ") : `${names.slice(0, TITLE_CHORDS).join(" ")} and more`;
}

/** What the device keeps of it. */
export const writeOwn = ({ key, slots }: OwnProgression): unknown => ({ key, chords: slots.map((s) => [chordText(s.chord), s.bars, s.voicing]) });

const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The progression as it was kept, `undefined` for what makes no sense. */
export function readOwn(v: unknown): OwnProgression | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { key: k, chords } = v as { key?: unknown; chords?: unknown };
  const key = readKey(k);
  if (key === undefined || !Array.isArray(chords)) return undefined;
  const slots = chords.flatMap((c: unknown): Slot[] => {
    const [name, bars, voicing] = Array.isArray(c) ? (c as unknown[]) : [];
    const chord = typeof name === "string" ? chordOf(name) : undefined;
    return chord === undefined || !whole(bars, 1, MAX_TOTAL) ? [] : [{ chord, bars, voicing: whole(voicing, 0, 999) ? voicing : null }];
  });
  return totalBars(slots) > MAX_TOTAL ? undefined : { key, slots };
}
