/**
 * Normalisation rules that do not depend on alphaTab's types (03 section 4): the bend value
 * guard, bend kind from points, key from a key signature, and the string-assignment pass for
 * notation-only tracks.
 */

import type { Bend, BendKind, BendPoint, Fretted, Instrument, Key, Letter, MidiNote } from "@gt/contracts";

/** Comparison tolerance for bend values in semitones. */
const EPS = 1e-9;

/** Largest valid bend value in quarter tones; anything above is in the 25-times scale. */
export const MAX_BEND_QUARTER_TONES = 12;

/** Divisor of the bend value guard (bad values seen: 25, 50, 100, 150). */
export const BEND_RESCALE_DIVISOR = 25;

/** alphaTab's bend offset scale: 0 to 60 across the note. */
const BEND_OFFSET_MAX = 60;

/** A raw bend point as files carry it: offset 0 to 60, value in quarter tones. */
export interface RawBendPoint {
  offset: number;
  value: number;
}

/** Result of {@link normaliseBend}. */
export interface NormalisedBend {
  /** Absent when the curve never leaves 0 (nothing to bend). */
  bend?: Bend;
  /** True when at least one value went through the guard (rule 1). */
  rescaled: boolean;
}

/**
 * Converts raw bend points to a {@link Bend}:
 * - rule 1, value guard: a value above 12 quarter tones is divided by 25;
 * - `at = offset / 60` (clamped to 0..1), `semitones = value / 2`;
 * - consecutive identical points are collapsed (alphaTab repeats the peak point of some
 *   preset shapes, which adds nothing to a piecewise-linear curve);
 * - rule 2: the kind comes from the points, never from the file's bend type.
 *
 * `continued` is true for a bend that continues the previous note's bend (alphaTab
 * `isContinuedBend`); it only decides whether a curve that starts bent is a held bend
 * (`hold`, `release`, ...) or a pre-bend (`prebend`, `prebendRelease`, ...).
 */
export function normaliseBend(raw: readonly RawBendPoint[], continued: boolean): NormalisedBend {
  let rescaled = false;
  const points: BendPoint[] = [];
  for (const p of raw) {
    let value = p.value;
    if (value > MAX_BEND_QUARTER_TONES) {
      value /= BEND_RESCALE_DIVISOR;
      rescaled = true;
    }
    const point: BendPoint = { at: clamp01(p.offset / BEND_OFFSET_MAX), semitones: value / 2 };
    const last = points.at(-1);
    if (last !== undefined && last.at === point.at && Math.abs(last.semitones - point.semitones) < EPS) continue;
    points.push(point);
  }
  if (!points.some((p) => Math.abs(p.semitones) > EPS)) return { rescaled };
  return { bend: { kind: bendKind(points, continued), points }, rescaled };
}

function clamp01(x: number): number {
  if (!Number.isFinite(x) || x < 0) return 0;
  return x > 1 ? 1 : x;
}

/**
 * Kind of a curve from its shape: the start value and the sequence of rising and falling
 * stretches (flat stretches ignored).
 */
function bendKind(points: readonly BendPoint[], continued: boolean): BendKind {
  const dirs: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const d = (points[i]?.semitones ?? 0) - (points[i - 1]?.semitones ?? 0);
    if (Math.abs(d) < EPS) continue;
    const s = Math.sign(d);
    if (dirs.at(-1) !== s) dirs.push(s);
  }
  const shape = dirs.join(",");
  const held = (points[0]?.semitones ?? 0) > EPS;
  if (!held) {
    if (shape === "1") return "bend";
    if (shape === "1,-1") return "bendRelease";
    return "custom";
  }
  if (continued) {
    if (shape === "") return "hold";
    if (shape === "1") return "bend";
    if (shape === "-1") return "release";
    if (shape === "1,-1") return "bendRelease";
    return "custom";
  }
  if (shape === "") return "prebend";
  if (shape === "1") return "prebendBend";
  if (shape === "-1") return "prebendRelease";
  return "custom";
}

/** Letters in circle-of-fifths order starting at F (F C G D A E B). */
const FIFTHS: readonly Letter[] = ["F", "C", "G", "D", "A", "E", "B"];

/**
 * Key from a key signature: `fifths` is -7 (seven flats) to 7 (seven sharps). The tonic is
 * found by position on the circle of fifths, so it is spelled by letter (F sharp major, not
 * G flat, for six sharps). Major is `ionian`, minor `aeolian`.
 */
export function keyFromSignature(fifths: number, minor: boolean): Key | undefined {
  if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) return undefined;
  // Major tonic sits one step after F on the circle; its relative minor three steps further.
  const pos = fifths + (minor ? 4 : 1);
  const letter = FIFTHS[((pos % 7) + 7) % 7] as Letter;
  const accidental = Math.floor(pos / 7);
  if (accidental < -2 || accidental > 2) return undefined;
  return { tonic: { letter, accidental: accidental as -2 | -1 | 0 | 1 | 2 }, mode: minor ? "aeolian" : "ionian" };
}

/** One note to place in {@link StringAssigner}: its pitch, or a position it must keep. */
export interface PitchToPlace {
  midi: MidiNote;
  /** A position already decided (a tie destination keeps its origin's string). */
  fixed?: Fretted;
}

/**
 * Assigns strings and frets to the notes of one beat after another (the notation-only pass,
 * 02 section 6). Returns, per input note, its position or `null` when it cannot be placed
 * (outside the neck, or more notes than strings).
 */
export type StringAssigner = (notes: readonly PitchToPlace[]) => (Fretted | null)[];

/** Search budget per beat: keeps hostile chords (dozens of notes) cheap and deterministic. */
const MAX_SEARCH_NODES = 20_000;
/**
 * Search budget per file, shared by every track: 2,000,000 nodes (about 100 worst-case
 * 16-note chords, well under a second). Once spent, the remaining notation-only notes are
 * placed greedily (see {@link createStringAssigner}), so a file of thousands of dense chords
 * costs linear time.
 */
export const MAX_FILE_SEARCH_NODES = 2_000_000;
/** Notes per beat the search considers; the rest of a larger chord stays unplaced. */
const MAX_SEARCH_NOTES = 16;
/** Cost of leaving a note unplaced: higher than any placement. */
const SKIP_COST = 1_000;
/** Cost per fret of a chord's span beyond four frets. */
const STRETCH_COST = 10;

/** Nodes left in a file's string-assignment search; shared by the assigners of one file. */
export interface SearchBudget {
  remaining: number;
}

/** A fresh file-level search budget of {@link MAX_FILE_SEARCH_NODES} nodes. */
export function createSearchBudget(): SearchBudget {
  return { remaining: MAX_FILE_SEARCH_NODES };
}

/**
 * Creates a {@link StringAssigner}: the lowest position that keeps the hand still. Each
 * beat's notes go on distinct strings, minimising the distance of fretted notes from the
 * previous beat's hand position (starting at the nut), with a small bias to lower frets and a
 * penalty for spans wider than four frets. Open strings cost nothing.
 *
 * The search spends nodes from `budget` (per file; a fresh one when omitted), at most 20,000
 * per beat. When the budget is spent, or the search ran out of nodes before placing every
 * note of a beat, the beat is placed greedily instead: free notes from highest to lowest
 * pitch each take the free string with the lowest cost from the hand position (lowest
 * string number on a tie), with no span penalty; a note with no free string that reaches it
 * stays unplaced.
 */
export function createStringAssigner(inst: Instrument, budget: SearchBudget = createSearchBudget()): StringAssigner {
  let anchor = 0;
  const strings = inst.tuning.length;
  const fretOf = (midi: MidiNote, s: number): number | null => {
    const open = inst.tuning[s - 1];
    if (open === undefined) return null;
    const fret = midi - open - inst.capo;
    return Number.isInteger(fret) && fret >= 0 && fret <= inst.frets ? fret : null;
  };

  return (notes) => {
    const out: (Fretted | null)[] = notes.map((n) => (n.fixed ? { ...n.fixed } : null));
    const used = new Set<number>();
    for (const n of notes) if (n.fixed) used.add(n.fixed.string);
    // Place free notes from highest to lowest pitch.
    const free = notes
      .map((n, i) => ({ n, i }))
      .filter(({ n }) => n.fixed === undefined)
      .sort((a, b) => b.n.midi - a.n.midi || a.i - b.i)
      .slice(0, MAX_SEARCH_NOTES);

    let best: { cost: number; picks: (Fretted | null)[] } = { cost: Number.POSITIVE_INFINITY, picks: [] };
    let nodes = 0;
    const limit = Math.min(MAX_SEARCH_NODES, Math.max(0, budget.remaining));
    const picks: (Fretted | null)[] = [];
    const placeCost = (fret: number): number => (fret === 0 ? 0 : Math.abs(fret - anchor) + fret * 0.01);
    const greedy = (): (Fretted | null)[] =>
      free.map(({ n }) => {
        let pick: Fretted | null = null;
        let pickCost = Number.POSITIVE_INFINITY;
        for (let s = 1; s <= strings; s++) {
          if (used.has(s)) continue;
          const fret = fretOf(n.midi, s);
          if (fret === null) continue;
          const c = placeCost(fret);
          if (c < pickCost) {
            pick = { string: s, fret };
            pickCost = c;
          }
        }
        if (pick !== null) used.add(pick.string);
        return pick;
      });
    const spanCost = (chosen: readonly (Fretted | null)[]): number => {
      const fretted = chosen.filter((p): p is Fretted => p !== null && p.fret > 0).map((p) => p.fret);
      if (fretted.length < 2) return 0;
      const span = Math.max(...fretted) - Math.min(...fretted);
      return span > 4 ? (span - 4) * STRETCH_COST : 0;
    };
    const search = (k: number, cost: number): void => {
      if (++nodes > limit || cost >= best.cost) return;
      if (k === free.length) {
        const total = cost + spanCost(picks);
        if (total < best.cost) best = { cost: total, picks: [...picks] };
        return;
      }
      const item = free[k];
      if (item === undefined) return;
      for (let s = 1; s <= strings; s++) {
        if (used.has(s)) continue;
        const fret = fretOf(item.n.midi, s);
        if (fret === null) continue;
        used.add(s);
        picks.push({ string: s, fret });
        search(k + 1, cost + placeCost(fret));
        picks.pop();
        used.delete(s);
      }
      picks.push(null);
      search(k + 1, cost + SKIP_COST);
      picks.pop();
    };
    if (limit > 0) search(0, 0);
    budget.remaining -= Math.min(nodes, limit);
    const chosen = best.picks.length === free.length ? best.picks : greedy();

    free.forEach(({ i }, k) => {
      out[i] = chosen[k] ?? null;
    });
    const fretted = out.filter((p): p is Fretted => p !== null && p.fret > 0);
    if (fretted.length > 0) anchor = fretted.reduce((sum, p) => sum + p.fret, 0) / fretted.length;
    return out;
  };
}
