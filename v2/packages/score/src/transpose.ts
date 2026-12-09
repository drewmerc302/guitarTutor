import type {
  Beat,
  ChordSymbol,
  Instrument,
  Key,
  Note,
  NoteName,
  PitchClass,
  Result,
  Score,
  Track,
  TransposeFailure,
  TransposeOptions,
} from "@gt/contracts";
import { fretsFor } from "@gt/fretboard";
import { getScale, pc, preferFlats, spell } from "@gt/theory";
import { MAX_FRET, clone } from "./common.js";

type Failure = { ok: false; reason: TransposeFailure; message: string };

function fail(reason: TransposeFailure, message: string): Failure {
  return { ok: false, reason, message };
}

function mod12(n: number): PitchClass {
  return (((n % 12) + 12) % 12) as PitchClass;
}

// Spelling contexts for chords outside any key: F major gives the flat spelling of every pitch
// class, G major the sharp one.
const FLAT_CONTEXT: Key = { tonic: { letter: "F", accidental: 0 }, mode: "ionian" };
const SHARP_CONTEXT: Key = { tonic: { letter: "G", accidental: 0 }, mode: "ionian" };

/**
 * Move a score by a number of semitones. Returns a new score; the input is never changed.
 *
 * - `same-shape`: every fret moves by `semitones`, strings stay. Fails with `fret-out-of-range`
 *   when any fret would leave 0 to 24.
 * - `same-position`: every note keeps its pitch shift but may change string, so the hand stays
 *   where it was. A bar's hand position is the fret range its notes used (at least four frets
 *   wide, from the lowest fretted note); a note may use an open string or any fret in that range.
 *   Among the strings that fit, the one with the smallest fret movement wins. Notes in one beat
 *   stay on different strings; tied notes keep one string and fret; notes joined by a hammer-on,
 *   pull-off or slide stay on one string. Fails with `no-string-assignment` when no such
 *   assignment exists. A round trip (`+n` then `-n`) restores every note's pitch and rhythm but
 *   not necessarily its string: the hand-position window follows the notes, so the way back may
 *   pick different strings than the original.
 *
 * Key signatures and chord symbols move with the music: a key is respelled with the fewest
 * accidentals, chords are spelled in the key in force. Percussion tracks are left alone.
 * `semitones` is rounded to a whole number; a non-finite value fails. Natural harmonics move their
 * touch point with their fret; other harmonic values are offsets from the fretted note and stay.
 * @public
 */
export function transpose(
  score: Score,
  semitones: number,
  opts: TransposeOptions,
): Result<Score, TransposeFailure> {
  if (!Number.isFinite(semitones)) {
    return fail(
      opts.refret === "same-shape" ? "fret-out-of-range" : "no-string-assignment",
      `cannot transpose by ${semitones} semitones`,
    );
  }
  const n = Math.round(semitones);
  const out = clone(score);
  const failure = opts.refret === "same-shape" ? sameShape(out, n) : samePosition(out, n);
  if (failure) return failure;
  respell(out, n);
  return { ok: true, value: out };
}

function pitched(score: Score): Track[] {
  return score.tracks.filter((t) => !t.isPercussion);
}

function allBeats(track: Track): { bar: number; voice: number; index: number; beat: Beat }[] {
  const out: { bar: number; voice: number; index: number; beat: Beat }[] = [];
  track.bars.forEach((bar, b) =>
    bar.voices.forEach((voice, v) => voice.forEach((beat, i) => out.push({ bar: b, voice: v, index: i, beat }))),
  );
  return out;
}

// ---------------------------------------------------------------------------
// same-shape
// ---------------------------------------------------------------------------

function sameShape(score: Score, n: number): Failure | undefined {
  for (const track of pitched(score)) {
    for (const { bar, voice, index, beat } of allBeats(track)) {
      for (const note of beat.notes) {
        const fret = note.fret + n;
        if (!Number.isInteger(fret) || fret < 0 || fret > MAX_FRET) {
          return fail(
            "fret-out-of-range",
            `track ${track.id}, bar ${bar + 1}, voice ${voice}, beat ${index}: string ${note.string} fret ${note.fret} moved by ${n} leaves 0 to ${MAX_FRET}`,
          );
        }
        note.fret = fret;
        note.midi += n;
        if (note.harmonic?.kind === "natural") note.harmonic.value += n;
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// same-position
// ---------------------------------------------------------------------------

interface NoteInfo {
  track: Track;
  bar: number;
  voice: number;
  beat: number;
  note: Note;
  /** Index of the chain (notes that must share a string) this note belongs to. */
  chain: number;
}

interface Option {
  string: number;
  frets: number[];
  cost: number;
}

const NODE_BUDGET = 200_000;

/** Fret on `string` that sounds `midi`, within the neck, or undefined. */
function fretFor(inst: Instrument, string: number, midi: number): number | undefined {
  if (!Number.isInteger(midi) || midi < 0) return undefined;
  const found = fretsFor(inst, string, mod12(midi));
  if (!found.ok) return undefined;
  const base = (inst.tuning[string - 1] as number) + inst.capo;
  return found.value.find((f) => base + f === midi && f <= MAX_FRET);
}

/** The fret range a bar's hand covers, from the notes it uses. */
function handWindow(track: Track, bar: number): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = 0;
  for (const voice of track.bars[bar]?.voices ?? []) {
    for (const beat of voice) {
      for (const note of beat.notes) {
        if (note.fret > 0) {
          lo = Math.min(lo, note.fret);
          hi = Math.max(hi, note.fret);
        }
      }
    }
  }
  if (!Number.isFinite(lo)) return [1, 4];
  return [lo, Math.max(hi, lo + 3)];
}

function samePosition(score: Score, n: number): Failure | undefined {
  for (const track of pitched(score)) {
    const failure = samePositionTrack(track, n);
    if (failure) return failure;
  }
  return undefined;
}

function samePositionTrack(track: Track, n: number): Failure | undefined {
  const inst = track.instrument;
  const infos: NoteInfo[] = [];
  const byRef = new Map<string, number>();
  const refKey = (bar: number, voice: number, beat: number, string: number): string =>
    `${bar}/${voice}/${beat}/${string}`;
  for (const { bar, voice, index, beat } of allBeats(track)) {
    for (const note of beat.notes) {
      byRef.set(refKey(bar, voice, index, note.string), infos.length);
      infos.push({ track, bar, voice, beat: index, note, chain: infos.length });
    }
  }

  // Union notes that must share a string: tie destination with origin, linked notes with the
  // next note on their string in the same voice.
  const parent = infos.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    let c = i;
    while (parent[c] !== r) {
      const next = parent[c] as number;
      parent[c] = r;
      c = next;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    parent[find(a)] = find(b);
  };
  const tieOrigin = new Map<number, number>();
  infos.forEach((info, i) => {
    const ref = info.note.tieFrom;
    if (ref !== undefined) {
      const o = byRef.get(refKey(ref.bar, ref.voice, ref.beat, ref.string));
      if (o !== undefined) {
        union(i, o);
        tieOrigin.set(i, o);
      }
    }
    if (info.note.link !== undefined) {
      const next = nextOnString(track, info);
      if (next !== undefined) {
        const j = byRef.get(refKey(next.bar, info.voice, next.beat, info.note.string));
        if (j !== undefined) union(i, j);
      }
    }
  });
  infos.forEach((info, i) => {
    info.chain = find(i);
  });

  // Chains and their options.
  const chainIds = [...new Set(infos.map((i) => i.chain))];
  const chainIndex = new Map<number, number>(chainIds.map((id, k) => [id, k]));
  const members: number[][] = chainIds.map(() => []);
  infos.forEach((info, i) => members[chainIndex.get(info.chain) as number]?.push(i));
  const windows = new Map<number, [number, number]>();
  const windowOf = (bar: number): [number, number] => {
    let w = windows.get(bar);
    if (w === undefined) {
      w = handWindow(track, bar);
      windows.set(bar, w);
    }
    return w;
  };
  const options: Option[][] = [];
  for (let c = 0; c < chainIds.length; c++) {
    const list: Option[] = [];
    for (let s = 1; s <= inst.tuning.length; s++) {
      const frets: number[] = [];
      let cost = 0;
      let fits = true;
      for (const m of members[c] as number[]) {
        const info = infos[m] as NoteInfo;
        const fret = fretFor(inst, s, info.note.midi + n);
        const [lo, hi] = windowOf(info.bar);
        if (fret === undefined || !(fret === 0 || (fret >= lo && fret <= hi))) {
          fits = false;
          break;
        }
        frets.push(fret);
        cost += Math.abs(fret - info.note.fret) * 16 + Math.abs(s - info.note.string);
      }
      if (fits) list.push({ string: s, frets, cost });
    }
    list.sort((a, b) => a.cost - b.cost || a.string - b.string);
    if (list.length === 0) {
      const first = infos[(members[c] as number[])[0] as number] as NoteInfo;
      return fail(
        "no-string-assignment",
        `track ${track.id}, bar ${first.bar + 1}: no string keeps string ${first.note.string} fret ${first.note.fret} moved by ${n} in the hand position`,
      );
    }
    options.push(list);
  }

  // Notes sounding in one beat must use different strings: those chains conflict.
  const conflicts: Set<number>[] = chainIds.map(() => new Set<number>());
  const beatChains = new Map<string, number[]>();
  infos.forEach((info) => {
    const k = `${info.bar}/${info.voice}/${info.beat}`;
    const list = beatChains.get(k) ?? [];
    list.push(chainIndex.get(info.chain) as number);
    beatChains.set(k, list);
  });
  for (const list of beatChains.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const x = list[a] as number;
        const y = list[b] as number;
        if (x === y) return fail("no-string-assignment", `track ${track.id}: two notes in one beat are tied to share a string`);
        conflicts[x]?.add(y);
        conflicts[y]?.add(x);
      }
    }
  }
  // Notes of different voices in one bar whose beats overlap in time sound together as well.
  const byBar = new Map<number, NoteInfo[]>();
  for (const info of infos) byBar.set(info.bar, [...(byBar.get(info.bar) ?? []), info]);
  const spanOf = (info: NoteInfo): [number, number] => {
    const bt = track.bars[info.bar]?.voices[info.voice]?.[info.beat] as Beat;
    return [bt.tick, bt.tick + bt.duration];
  };
  for (const list of byBar.values()) {
    for (let a = 0; a < list.length; a++) {
      const ia = list[a] as NoteInfo;
      const [s1, e1] = spanOf(ia);
      for (let b = a + 1; b < list.length; b++) {
        const ib = list[b] as NoteInfo;
        if (ia.voice === ib.voice) continue;
        const [s2, e2] = spanOf(ib);
        if (!(s1 < e2 && s2 < e1)) continue;
        const x = chainIndex.get(ia.chain) as number;
        const y = chainIndex.get(ib.chain) as number;
        if (x === y) return fail("no-string-assignment", `track ${track.id}: two notes sounding together are tied to share a string`);
        conflicts[x]?.add(y);
        conflicts[y]?.add(x);
      }
    }
  }

  // Solve each connected group of conflicting chains for the cheapest assignment.
  const chosen: number[] = chainIds.map(() => 0);
  const seen = new Set<number>();
  for (let start = 0; start < chainIds.length; start++) {
    if (seen.has(start)) continue;
    const comp: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length > 0) {
      const c = stack.pop() as number;
      comp.push(c);
      for (const d of conflicts[c] ?? []) {
        if (!seen.has(d)) {
          seen.add(d);
          stack.push(d);
        }
      }
    }
    const solved = solveComponent(comp, options, conflicts);
    if (solved === undefined) {
      return fail("no-string-assignment", `track ${track.id}: the notes of one chord cannot all stay in the hand position`);
    }
    comp.forEach((c, k) => {
      chosen[c] = solved[k] as number;
    });
  }

  // Apply.
  members.forEach((ms, c) => {
    const opt = (options[c] as Option[])[chosen[c] as number] as Option;
    ms.forEach((m, k) => {
      const info = infos[m] as NoteInfo;
      const fret = opt.frets[k] as number;
      if (info.note.harmonic?.kind === "natural") info.note.harmonic.value += fret - info.note.fret;
      info.note.string = opt.string;
      info.note.fret = fret;
      info.note.midi += n;
    });
  });
  for (const [dest, o] of tieOrigin) {
    const info = infos[dest] as NoteInfo;
    if (info.note.tieFrom !== undefined) info.note.tieFrom.string = (infos[o] as NoteInfo).note.string;
  }
  return undefined;
}

/**
 * The beat immediately after this note's in the same voice (the first beat of the next bar when
 * this is the last of its bar), when it has a note on this note's string. A link whose successor
 * is on another string, is a rest, or does not exist adds no constraint.
 */
function nextOnString(track: Track, info: NoteInfo): { bar: number; beat: number } | undefined {
  const voice = track.bars[info.bar]?.voices[info.voice];
  let bar = info.bar;
  let beat = info.beat + 1;
  if (voice !== undefined && beat >= voice.length) {
    bar += 1;
    beat = 0;
  }
  const target = track.bars[bar]?.voices[info.voice]?.[beat];
  if (target?.notes.some((x) => x.string === info.note.string) === true) return { bar, beat };
  return undefined;
}

/**
 * Depth-first search for the cheapest assignment of one option per chain such that conflicting
 * chains use different strings. Returns the chosen option index per chain of `comp`, or undefined
 * when none exists (or the search budget runs out before any is found).
 */
function solveComponent(comp: number[], options: Option[][], conflicts: Set<number>[]): number[] | undefined {
  const order = [...comp].sort((a, b) => (options[a] as Option[]).length - (options[b] as Option[]).length || a - b);
  const slot = new Map<number, number>(order.map((c, k) => [c, k]));
  const minCost = order.map((c) => ((options[c] as Option[])[0] as Option).cost);
  const suffix: number[] = new Array<number>(order.length + 1).fill(0);
  for (let k = order.length - 1; k >= 0; k--) suffix[k] = (suffix[k + 1] as number) + (minCost[k] as number);

  const pick: number[] = new Array<number>(order.length).fill(-1);
  let best: number[] | undefined;
  let bestCost = Number.POSITIVE_INFINITY;
  let nodes = 0;

  const go = (k: number, cost: number): void => {
    if (nodes++ > NODE_BUDGET) return;
    if (k === order.length) {
      if (cost < bestCost) {
        bestCost = cost;
        best = [...pick];
      }
      return;
    }
    const c = order[k] as number;
    const opts = options[c] as Option[];
    for (let o = 0; o < opts.length; o++) {
      const opt = opts[o] as Option;
      if (cost + opt.cost + (suffix[k + 1] as number) >= bestCost) break;
      let clash = false;
      for (const d of conflicts[c] ?? []) {
        const s = slot.get(d);
        if (s !== undefined && s < k && ((options[d] as Option[])[pick[s] as number] as Option).string === opt.string) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      pick[k] = o;
      go(k + 1, cost + opt.cost);
    }
    pick[k] = -1;
  };
  go(0, 0);
  if (best === undefined) return undefined;
  const result: number[] = new Array<number>(comp.length).fill(0);
  comp.forEach((c, i) => {
    result[i] = (best as number[])[slot.get(c) as number] as number;
  });
  return result;
}

// ---------------------------------------------------------------------------
// keys and chords
// ---------------------------------------------------------------------------

function transposeKey(key: Key, n: number): Key {
  const target = mod12(pc(key.tonic) + n);
  const scale = getScale(key.mode);
  const flats = scale.ok ? preferFlats(target, scale.value) : key.tonic.accidental < 0;
  return { tonic: spell(flats ? FLAT_CONTEXT : SHARP_CONTEXT, target), mode: key.mode };
}

function transposeName(name: NoteName, n: number, key: Key | undefined): NoteName {
  const target = mod12(pc(name) + n);
  return spell(key ?? (name.accidental < 0 ? FLAT_CONTEXT : SHARP_CONTEXT), target);
}

function respell(score: Score, n: number): void {
  const keyAt: (Key | undefined)[] = [];
  let active: Key | undefined;
  for (const mb of score.masterBars) {
    if (mb.key !== undefined) {
      mb.key = transposeKey(mb.key, n);
      active = mb.key;
    }
    keyAt.push(active);
  }
  for (const track of pitched(score)) {
    for (const { bar, beat } of allBeats(track)) {
      const chord: ChordSymbol | undefined = beat.chord;
      if (chord === undefined) continue;
      const key = keyAt[bar];
      chord.root = transposeName(chord.root, n, key);
      if (chord.bass !== undefined) chord.bass = transposeName(chord.bass, n, key);
    }
  }
}
