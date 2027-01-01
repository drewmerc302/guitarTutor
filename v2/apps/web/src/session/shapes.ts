/** How the chords of a progression are played: as full chords or as triads on three strings, and in which part of the neck. */

import type { ChordSymbol, FretNumber, Instrument, Key, StringSet, TriadQualityId, Voicing } from "@gt/contracts";
import { selectVoicings, triadVoicings, voicings } from "@gt/fretboard";
import { CHORDS, chordPcs, pc, transposeProgression } from "@gt/theory";
import { shapeOf, voiceChords, type VoicedChord } from "./make";
import { chordOf, chordText } from "./music";

export type NeckArea = "low" | "middle" | "high";

/** A shape that stays as it is while the other chords come to it: the chord by its name, and its frets, string 1 first. */
export interface PinnedShape {
  chord: string;
  frets: Voicing["frets"];
}

export interface ChordShapes {
  as: "full" | "triads";
  /** The strings of the triads, the lowest-pitched first. */
  strings: StringSet;
  area: NeckArea;
  /** With a shape pinned the others are near it, whatever the part of the neck. Left out where there is none. */
  pin?: PinnedShape;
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
export const isFirst = (how: ChordShapes, chords: readonly ChordSymbol[]): boolean => how.as === "full" && how.area === "low" && how.pin === undefined && !chords.some(isPower);

// ---------------------------------------------------------------------------
// A pinned shape

/** The same chord, however its notes are spelled. */
function sameChord(a: ChordSymbol, b: ChordSymbol): boolean {
  const bass = (c: ChordSymbol): number | null => (c.bass === undefined ? null : pc(c.bass));
  return a.quality === b.quality && pc(a.root) === pc(b.root) && bass(a) === bass(b);
}

/** Whether this is the chord that is pinned. */
export function isPinned(pin: PinnedShape | undefined, chord: ChordSymbol): boolean {
  const held = pin === undefined ? undefined : chordOf(pin.chord);
  return held !== undefined && sameChord(held, chord);
}

/** The pinned shape as a hand holds it; `null` where its frets are not that chord, as in another tuning. */
function pinnedShape(instrument: Instrument, chord: ChordSymbol, { frets }: PinnedShape): Voicing | null {
  const tones = new Set<number>([...chordPcs(chord), ...(chord.bass === undefined ? [] : [pc(chord.bass)])]);
  const sounds = instrument.tuning.flatMap((open, i) => {
    const fret = frets[i] ?? null;
    return fret === null ? [] : [(open + instrument.capo + fret) % 12];
  });
  if (frets.length !== instrument.tuning.length || sounds.length === 0 || !sounds.every((n) => tones.has(n)) || frets.some((f) => f !== null && f > instrument.frets)) return null;
  return shapeOf(instrument, chord, frets);
}

/** The choice without its pin. */
export const unpinned = ({ as, strings, area }: ChordShapes): ChordShapes => ({ as, strings, area });

/** The choice as it is for these chords: a pin counts only while its chord is one of them and its frets sound it. */
export function inForce(instrument: Instrument, how: ChordShapes, chords: readonly ChordSymbol[]): ChordShapes {
  const { pin } = how;
  if (pin === undefined) return how;
  const chord = chords.find((c) => isPinned(pin, c));
  return chord !== undefined && pinnedShape(instrument, chord, pin) !== null ? how : unpinned(how);
}

/** The first and the last fret that the pinned shape holds. */
export function pinnedArea({ frets }: PinnedShape): { from: FretNumber; to: FretNumber } {
  const held = fretted(frets);
  return held.length === 0 ? { from: 1, to: 4 } : { from: Math.min(...held), to: Math.max(...held) };
}

/** The pinned shape moved along with its key, up or down, whichever is nearer. `null` for one with open strings, which do not move, and where the neck has no room. */
export function slidPin(instrument: Instrument, pin: PinnedShape, semitones: number, key: Key): PinnedShape | null {
  const chord = chordOf(pin.chord);
  const up = ((semitones % 12) + 12) % 12;
  const [moved] = chord === undefined ? [] : transposeProgression([chord], up, key);
  if (moved === undefined) return null;
  const { from, to } = pinnedArea(pin);
  const by = up === 0 ? 0 : [up - 12, up].filter((n) => from + n >= 1 && to + n <= instrument.frets).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  if (by === undefined || (by !== 0 && pin.frets.includes(0))) return null;
  return { chord: chordText(moved), frets: pin.frets.map((f) => (f === null ? null : f + by)) };
}

/** How many shapes of a chord are looked through for the one nearest to a pinned shape. */
const NEAR_AMONG = 200;
/** How many frets to either side of a pinned shape the other shapes of a chord are offered. */
const NEAR_FRETS = 3;

/** The frets round a pinned shape where the others are offered. */
function aroundPin(pin: PinnedShape): { from: number; to: number } {
  const { from, to } = pinnedArea(pin);
  return { from: Math.max(1, from - NEAR_FRETS), to: to + NEAR_FRETS };
}

/** The shapes of a chord that can go with a pinned one: beside an open chord those players know, and beside any other none with open strings. */
function besidePin(instrument: Instrument, chord: ChordSymbol, how: ChordShapes, pin: PinnedShape): readonly Voicing[] {
  const triads = how.as === "triads" ? triadsFor(instrument, chord, how.strings, aroundPin(pin)) : [];
  if (triads.length > 0) return triads;
  const power = isPower(chord) ? powerFor(instrument, chord, aroundPin(pin)) : [];
  if (power.length > 0) return power;
  const few = voicings(instrument, chord);
  if (!few.ok) return [];
  if (!pin.frets.includes(0)) {
    const r = voicings(instrument, chord, { maxResults: NEAR_AMONG });
    const closed = r.ok ? r.value.filter((v) => !v.frets.includes(0)) : [];
    return closed.length > 0 ? closed : few.value;
  }
  const inside = few.value.filter((v) => outside(v, aroundPin(pin)) === 0);
  const known = inside.filter((v) => v.source !== "generated");
  return known.length > 0 ? known : inside.length > 0 ? inside : few.value;
}

/** A shape for each chord, as `shapesFor` has them: the pinned one as it is, the others for the shortest way to it and between them. */
function shapesNear(instrument: Instrument, chords: readonly ChordSymbol[], how: ChordShapes, pin: PinnedShape): VoicedChord[] {
  const each = new Map<string, { chord: ChordSymbol; options: readonly Voicing[]; held: boolean }>();
  for (const chord of chords) {
    const name = chordText(chord);
    if (each.has(name)) continue;
    const held = isPinned(pin, chord) ? pinnedShape(instrument, chord, pin) : null;
    each.set(name, { chord, options: held === null ? besidePin(instrument, chord, how, pin) : [held], held: held !== null });
  }
  const all = [...each.values()].filter((c) => c.options.length > 0);
  // Gone round so that it begins with the pinned one: the way round is looked for from each shape of the first chord, and that one has a single shape.
  const first = Math.max(0, all.findIndex((c) => c.held));
  const playable = [...all.slice(first), ...all.slice(0, first)];
  const r = selectVoicings(
    playable.map((c) => c.chord),
    playable.map((c) => c.options),
    { locks: playable.flatMap((c, chord) => (c.held ? [{ chord, candidate: 0 }] : [])), loop: true },
  );
  const around = aroundPin(pin);
  const voiced = new Map(
    playable.map((c, i): [string, Pick<VoicedChord, "options" | "pick">] => {
      const chosen = r.ok ? (r.value.picks[i] ?? 0) : 0;
      // What "Next shape" goes through is near it too, not all over the neck.
      const near = c.options.map((v, at) => ({ v, at })).filter(({ v, at }) => at === chosen || outside(v, around) === 0);
      return [chordText(c.chord), { options: near.map(({ v }) => v), pick: near.findIndex(({ at }) => at === chosen) }];
    }),
  );
  return chords.map((chord) => ({ chord, ...(voiced.get(chordText(chord)) ?? { options: [], pick: -1 }) }));
}

/** A shape for each chord, the same one wherever the chord comes again, so that the hand moves as little as it can between them. */
export function shapesFor(instrument: Instrument, chords: readonly ChordSymbol[], how: ChordShapes): VoicedChord[] {
  if (how.pin !== undefined) return shapesNear(instrument, chords, how, how.pin);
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

/** The most strings a pinned shape is read for, and the highest fret: a device's text is never believed without a look. */
const MOST_STRINGS = 12;
const MOST_FRETS = 36;

function readPin(v: unknown): PinnedShape | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { chord, frets } = v as Record<string, unknown>;
  if (typeof chord !== "string" || chordOf(chord) === undefined) return undefined;
  if (!Array.isArray(frets) || frets.length > MOST_STRINGS || !frets.every((f) => f === null || (Number.isInteger(f) && (f as number) >= 0 && (f as number) <= MOST_FRETS))) return undefined;
  return { chord, frets: [...(frets as Voicing["frets"])] };
}

/** The choice as it was kept, `undefined` for what makes no sense. A pin that makes none is left out. */
export function readShapes(v: unknown): ChordShapes | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { as, strings, area, pin: kept } = v as Record<string, unknown>;
  if ((as !== "full" && as !== "triads") || !NECK_AREAS.some((a) => a.value === area)) return undefined;
  if (!Array.isArray(strings) || strings.length !== 3 || !strings.every((s, i) => Number.isInteger(s) && s === (strings[0] as number) - i && s >= 1)) return undefined;
  const pin = readPin(kept);
  return { as, strings: strings as StringSet, area: area as NeckArea, ...(pin === undefined ? {} : { pin }) };
}
