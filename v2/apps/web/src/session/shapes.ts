/** How the chords of a progression are played: as full chords or as triads on three strings, and in which part of the neck. */

import type { ChordSymbol, FretNumber, Instrument, StringSet, TriadQualityId, Voicing } from "@gt/contracts";
import { selectVoicings, triadVoicings, voicings } from "@gt/fretboard";
import { CHORDS, pc } from "@gt/theory";
import { shapeOf, voiceChords, type VoicedChord } from "./make";
import { chordText } from "./music";

export type NeckArea = "low" | "middle" | "high";

export interface ChordShapes {
  as: "full" | "triads";
  /** The strings of the triads, the lowest-pitched first. */
  strings: StringSet;
  area: NeckArea;
}

/** The parts of the neck, by their first and last fret. The open strings belong to the lowest. */
export const NECK_AREAS: readonly { value: NeckArea; label: string; from: FretNumber; to: FretNumber }[] = [
  { value: "low", label: "Low 1–5", from: 1, to: 5 },
  { value: "middle", label: "Middle 5–9", from: 5, to: 9 },
  { value: "high", label: "High 9–14", from: 9, to: 14 },
];

/** Open chords, as a beginner's book has them. */
export const FIRST_SHAPES: ChordShapes = { as: "full", strings: [4, 3, 2], area: "low" };

const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

/** The groups of three strings next to each other, from the lowest-pitched, called by their open notes ("D G B"). */
export function stringSets(instrument: Instrument): { value: StringSet; label: string }[] {
  const name = (string: number): string => NAMES[(((instrument.tuning[string - 1] ?? 0) % 12) + 12) % 12] ?? "";
  return Array.from({ length: Math.max(0, instrument.tuning.length - 2) }, (_, i) => {
    const low = instrument.tuning.length - i;
    const value: StringSet = [low, low - 1, low - 2];
    return { value, label: value.map(name).join(" ") };
  });
}

export const sameStrings = (a: StringSet, b: StringSet): boolean => a.every((s, i) => s === b[i]);

/** The three notes a chord comes down to: its root, its third (or the note in its place) and its fifth. `null` for a power chord, which has two. */
export function triadOf(chord: ChordSymbol): ChordSymbol | null {
  const has = (semitones: number): boolean => (CHORDS[chord.quality].intervals as readonly number[]).includes(semitones);
  let quality: TriadQualityId;
  if (has(4)) quality = has(8) && !has(7) ? "aug" : "maj";
  else if (has(3)) quality = has(6) && !has(7) ? "dim" : "m";
  else if (has(5)) quality = "sus4";
  else if (has(2)) quality = "sus2";
  else return null;
  return { root: chord.root, quality };
}

const fretted = (frets: Voicing["frets"]): number[] => frets.filter((f): f is number => f !== null && f > 0);

/** How many frets a shape lies outside its part of the neck; 0 inside it. An open string is outside of all but the lowest. */
function outside(v: Voicing, { from, to }: { from: number; to: number }): number {
  const low = from === 1;
  if (!low && v.frets.includes(0)) return Number.POSITIVE_INFINITY;
  const held = fretted(v.frets);
  return held.length === 0 ? 0 : Math.max(0, from - Math.min(...held)) + Math.max(0, Math.max(...held) - to);
}

/** Those inside the part of the neck; where there is none, the nearest to it. */
function nearest(shapes: readonly Voicing[], area: { from: number; to: number }): Voicing[] {
  const least = Math.min(...shapes.map((v) => outside(v, area)));
  return Number.isFinite(least) ? shapes.filter((v) => outside(v, area) === least) : [];
}

function triadsFor(instrument: Instrument, chord: ChordSymbol, strings: StringSet, area: { from: number; to: number }): Voicing[] {
  const triad = triadOf(chord);
  if (triad === null) return [];
  const r = triadVoicings(instrument, triad.root, triad.quality as TriadQualityId, strings, Math.min(instrument.frets, area.to + 3));
  const shapes = !r.ok
    ? []
    : r.value.flatMap((t) => {
        const frets: Voicing["frets"] = instrument.tuning.map((_, i) => t.notes.find((n) => n.string === i + 1)?.fret ?? null);
        return shapeOf(instrument, triad, frets) ?? [];
      });
  return nearest(shapes, area);
}

/** A power chord as a hand holds it: the root on one of the two lowest strings with its fifth and its octave over it, or on an open string. */
function powerFor(instrument: Instrument, chord: ChordSymbol, area: { from: number; to: number }): Voicing[] {
  const { tuning } = instrument;
  const root = pc(chord.root);
  const shapes = tuning.flatMap((open, i) => {
    // Frets are counted from the capo.
    const fret = (((root - open - instrument.capo) % 12) + 12) % 12;
    if (i < tuning.length - 3 || (i === tuning.length - 3 && fret > 0)) return [];
    return [fret, fret + 12].flatMap((at) => {
      const over = [7, 12].map((up, n) => open + at + up - (tuning[i - n - 1] ?? 0));
      if (at + 4 > instrument.frets || over.some((f) => f < at || f > at + 4)) return [];
      const frets: Voicing["frets"] = tuning.map((_, s) => (s === i ? at : s === i - 1 ? (over[0] ?? null) : s === i - 2 ? (over[1] ?? null) : null));
      return shapeOf(instrument, chord, frets) ?? [];
    });
  });
  return nearest(shapes, area);
}

/** Full chords in a part of the neck away from the nut: the shapes players know by their place first, then any other. */
function fullFor(instrument: Instrument, chord: ChordSymbol, area: { from: number; to: number }): Voicing[] {
  const r = voicings(instrument, chord, { maxResults: 60 });
  if (!r.ok) return [];
  const known = r.value.filter((v) => v.source !== "generated");
  for (const shapes of [known, r.value]) {
    const inside = shapes.filter((v) => outside(v, area) === 0);
    if (inside.length > 0) return inside.sort((a, b) => a.difficulty - b.difficulty).slice(0, 6);
  }
  return nearest(r.value, area).slice(0, 6);
}

const isPower = (chord: ChordSymbol): boolean => chord.quality === "5";

/** Whether these are the open chords, which are found by their place in the list. The first of a power chord is seldom one to strum. */
export const isFirst = (how: ChordShapes, chords: readonly ChordSymbol[]): boolean => how.as === "full" && how.area === "low" && !chords.some(isPower);

/** A shape for each chord, the same one wherever the chord comes again, so that the hand moves as little as it can between them. */
export function shapesFor(instrument: Instrument, chords: readonly ChordSymbol[], how: ChordShapes): VoicedChord[] {
  const area = NECK_AREAS.find((a) => a.value === how.area) ?? { from: 1, to: 5 };
  const open = (chord: ChordSymbol): readonly Voicing[] => {
    const v = voiceChords(instrument, [{ chord, voicing: 0 }])[0];
    const first = v?.options[v.pick];
    return first === undefined ? [] : [first];
  };
  const each = new Map<string, { chord: ChordSymbol; options: readonly Voicing[] }>();
  for (const chord of chords) {
    if (each.has(chordText(chord))) continue;
    const triads = how.as === "triads" ? triadsFor(instrument, chord, how.strings, area) : [];
    const power = isPower(chord) ? powerFor(instrument, chord, area) : [];
    each.set(chordText(chord), { chord, options: triads.length > 0 ? triads : power.length > 0 ? power : how.area === "low" ? open(chord) : fullFor(instrument, chord, area) });
  }
  const playable = [...each.values()].filter((c) => c.options.length > 0);
  const r = selectVoicings(
    playable.map((c) => c.chord),
    playable.map((c) => c.options),
    { loop: true },
  );
  const picks = new Map(playable.map((c, i) => [c, r.ok ? (r.value.picks[i] ?? 0) : 0]));
  return chords.map((chord) => {
    const c = each.get(chordText(chord));
    return c === undefined || c.options.length === 0 ? { chord, options: [], pick: -1 } : { chord, options: c.options, pick: picks.get(c) ?? 0 };
  });
}

/** The choice as it was kept, `undefined` for what makes no sense. */
export function readShapes(v: unknown): ChordShapes | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { as, strings, area } = v as Record<string, unknown>;
  if ((as !== "full" && as !== "triads") || !NECK_AREAS.some((a) => a.value === area)) return undefined;
  if (!Array.isArray(strings) || strings.length !== 3 || !strings.every((s, i) => Number.isInteger(s) && s === (strings[0] as number) - i && s >= 1)) return undefined;
  return { as, strings: strings as StringSet, area: area as NeckArea };
}
