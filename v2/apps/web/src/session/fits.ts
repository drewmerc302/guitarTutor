/** The common progressions a chord is a chord of, in the keys where it is one, with the other chords in the shapes nearest to the one that is held. */

import type { ChordDiagramVM, ChordSymbol, Instrument, Key, ProgressionPreset, Voicing } from "@gt/contracts";
import { PROGRESSION_PRESETS, pc, resolvePreset } from "@gt/theory";
import { chordDiagramVM } from "@gt/viewmodels";
import { TONICS, chordText, noteText, usualRoot } from "./music";
import { presetName, presetSteps } from "./progression";
import { FIRST_SHAPES, isPinned, shapesFor, type PinnedShape } from "./shapes";

/** A common progression in a key that has the chord. */
export interface ProgressionFit {
  presetId: string;
  key: Key;
  /** What it is called with its key: "Jazz turnaround in G". */
  name: string;
  /** The steps the chord has there, in order: "V7". A chord can be there on more than one. */
  steps: readonly string[];
  /** Each of its chords once, in order, and whether it is the one that is held. */
  chords: readonly { name: string; held: boolean; diagram: ChordDiagramVM | null }[];
  pin: PinnedShape;
}

/** The modes a common progression differs in. One that is always as it is written is in the mode of its first step: a minor blues in a minor key. */
function modesOf(preset: ProgressionPreset): readonly Key["mode"][] {
  if (preset.minorQualities !== undefined) return ["ionian", "aeolian"];
  const home = preset.degrees.findIndex((d) => d.degree === 1 && d.accidental === undefined);
  return [/^m(?!aj)/.test(preset.qualities?.[home] ?? "") ? "aeolian" : "ionian"];
}

/** A progression in a key, before its shapes are looked for. */
interface Found {
  preset: ProgressionPreset;
  key: Key;
  chords: readonly ChordSymbol[];
  /** In how many of its bars the chord is, and the first of them. */
  times: number;
  first: number;
}

/** The fits of one progression, those with the most of the chord first. */
function foundIn(preset: ProgressionPreset, pin: PinnedShape): Found[] {
  return modesOf(preset)
    .flatMap((mode) => TONICS.map(({ note }): Key => ({ tonic: usualRoot(pc(note), mode === "aeolian").note, mode })))
    .flatMap((key): Found[] => {
      const r = resolvePreset(preset, key);
      const chords = r.ok ? r.value : [];
      const first = chords.findIndex((c) => isPinned(pin, c));
      return first < 0 ? [] : [{ preset, key, chords, times: chords.filter((c) => isPinned(pin, c)).length, first }];
    })
    .sort((a, b) => b.times - a.times || a.first - b.first);
}

/**
 * Every common progression with the chord in it, in each key where it has it. One of each comes first, then the same ones
 * in their other keys, so that the top of the list has the most to choose from.
 */
export function progressionsWith(instrument: Instrument, { root, quality }: ChordSymbol, frets: Voicing["frets"]): ProgressionFit[] {
  // A shape with another note than the root lowest is still that chord, and is what makes it its own.
  const pin: PinnedShape = { chord: chordText({ root, quality }), frets: [...frets] };
  const all = PROGRESSION_PRESETS.map((preset) => foundIn(preset, pin));
  const most = Math.max(0, ...all.map((found) => found.length));
  const inTurn = Array.from({ length: most }, (_, i) => all.flatMap((found) => found[i] ?? [])).flat();
  return inTurn.map(({ preset, key, chords }) => {
    const steps = presetSteps(preset, key);
    const each = [...new Map(chords.map((c) => [chordText(c), c])).values()];
    return {
      presetId: preset.id,
      key,
      name: `${presetName(preset)} in ${noteText(key.tonic)}${preset.minorQualities !== undefined && key.mode === "aeolian" ? " minor" : ""}`,
      steps: [...new Set(steps.filter((_, i) => chords[i] !== undefined && isPinned(pin, chords[i])))],
      chords: shapesFor(instrument, each, { ...FIRST_SHAPES, pin }).map(({ chord, options, pick }) => {
        const shape = options[pick];
        return { name: chordText(chord), held: isPinned(pin, chord), diagram: shape === undefined ? null : chordDiagramVM(chord, shape) };
      }),
      pin,
    };
  });
}
