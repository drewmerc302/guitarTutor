import type {
  AccentRule,
  ExerciseFailure,
  ExerciseInput,
  ExerciseRhythm,
  Instrument,
  Note,
  Result,
  Score,
  ScoreEvent,
  TimeSignature,
} from "@gt/contracts";
import { scoreFromEvents } from "@gt/score";
import { resolveLensNotes } from "./lens.js";
import type { LensNote, ResolvedLens } from "./lens.js";
import { patternGroups } from "./patterns.js";
import { pickSequence } from "./picking.js";

const PPQ = 960;

/** Ticks per note of each rhythm: 960 whole, or split 2, 3, 4, 5 and 6 ways. */
const SLOT_TICKS: Readonly<Record<ExerciseRhythm, number>> = {
  quarters: PPQ,
  eighths: PPQ / 2,
  triplets: PPQ / 3,
  sixteenths: PPQ / 4,
  quintuplets: PPQ / 5,
  sextuplets: PPQ / 6,
};

const UNITS = [1, 2, 4, 8, 16, 32, 64];

const mod12 = (x: number): number => ((x % 12) + 12) % 12;

/** One played note before timing: its index in the source list and whether it opens a group. */
interface Step {
  index: number;
  groupStart: boolean;
}

function fail(reason: ExerciseFailure, message: string): Result<Score, ExerciseFailure> {
  return { ok: false, reason, message };
}

function barTicks(ts: TimeSignature): number {
  return (ts[0] * PPQ * 4) / ts[1];
}

/** Ticks of one beat: a dotted quarter in compound meters (6/8, 9/8, 12/8), else one unit of the meter. */
function beatTicks(ts: TimeSignature): number {
  const [n, unit] = ts;
  return unit === 8 && n > 3 && n % 3 === 0 ? (PPQ * 3) / 2 : (PPQ * 4) / unit;
}

/** Steps of the pattern over `notes`, low to high. */
function stepsOf(pattern: ExerciseInput["pattern"], notes: readonly LensNote[]): Step[] {
  return patternGroups(pattern, notes).flatMap((group) =>
    group.map((index, k): Step => ({ index, groupStart: k === 0 })),
  );
}

/** The pattern played downward: over the reversed list, indices mapped back. */
function stepsDown(pattern: ExerciseInput["pattern"], notes: readonly LensNote[]): Step[] {
  const last = notes.length - 1;
  return stepsOf(pattern, [...notes].reverse()).map((s) => ({ index: last - s.index, groupStart: s.groupStart }));
}

function directed(input: ExerciseInput, notes: readonly LensNote[]): Step[] {
  if (input.direction === "up") return stepsOf(input.pattern, notes);
  if (input.direction === "down") return stepsDown(input.pattern, notes);
  const up = stepsOf(input.pattern, notes);
  const down = stepsDown(input.pattern, notes);
  const top = up[up.length - 1];
  const first = down[0];
  if (top !== undefined && first !== undefined && top.index === first.index) {
    // The top note is not repeated; its group start passes to the note after it.
    const rest = down.slice(1);
    const next = rest[0];
    if (first.groupStart && next !== undefined) rest[0] = { index: next.index, groupStart: true };
    return [...up, ...rest];
  }
  return [...up, ...down];
}

/** Four consecutive frets on every string, lowest string first: the spider's 1-2-3-4 on each string. */
function spiderNotes(inst: Instrument, lens: ResolvedLens): LensNote[] | undefined {
  if (inst.frets < 4) return undefined;
  const lowest = Math.min(...lens.notes.map((n) => n.fret));
  const base = Math.min(Math.max(1, lowest), inst.frets - 3);
  const out: LensNote[] = [];
  for (let s = inst.tuning.length; s >= 1; s--) {
    for (let f = base; f < base + 4; f++) {
      out.push({ string: s, fret: f, midi: (inst.tuning[s - 1] as number) + inst.capo + f });
    }
  }
  return out;
}

/** The lens note with the root's pitch class nearest in pitch to `midi` (lower on a tie). */
function nearestRoot(lens: ResolvedLens, midi: number): LensNote | undefined {
  let best: LensNote | undefined;
  for (const n of lens.notes) {
    if (mod12(n.midi) !== lens.rootPc) continue;
    if (best === undefined || Math.abs(n.midi - midi) < Math.abs(best.midi - midi)) best = n;
  }
  return best;
}

/**
 * The two notes of each string between which the hand moves, by string: a string
 * whose notes span more than a hand's four frets has one move. The finger that
 * plays the lowest of four notes slides on to the second; with three it is the
 * one on the middle note that slides on to the highest.
 */
function shiftsOf(notes: readonly LensNote[]): ReadonlyMap<number, readonly [number, number]> {
  const out = new Map<number, readonly [number, number]>();
  for (const string of new Set(notes.map((n) => n.string))) {
    const frets = [...new Set(notes.filter((n) => n.string === string).map((n) => n.fret))].sort((a, b) => a - b);
    const last = frets.length - 1;
    if (last < 2 || (frets[last] as number) - (frets[0] as number) < 4) continue;
    const at = last > 2 ? 0 : last - 1;
    out.set(string, [frets[at] as number, frets[at + 1] as number]);
  }
  return out;
}

/** The notes from the lowest root to the highest: all of them when there are not two roots. */
function betweenRoots(lens: ResolvedLens): LensNote[] {
  const roots = lens.notes.filter((n) => mod12(n.midi) === lens.rootPc).map((n) => n.midi);
  const [lo, hi] = [Math.min(...roots), Math.max(...roots)];
  return roots.length === 0 || lo === hi ? lens.notes : lens.notes.filter((n) => n.midi >= lo && n.midi <= hi);
}

interface Accenter {
  rule: AccentRule;
  lens: ResolvedLens;
  bar: number;
  beat: number;
  /** True when every group is a single note, so groups are taken one per beat. */
  ungrouped: boolean;
}

function accentOf(a: Accenter, tick: number, note: LensNote, prev: LensNote | undefined, groupStart: boolean): 0 | 1 {
  const onBeat = tick % a.beat === 0;
  switch (a.rule) {
    case "none":
      return 0;
    case "beat":
      return onBeat ? 1 : 0;
    case "group-start":
      return (a.ungrouped ? onBeat : groupStart) ? 1 : 0;
    case "string-change":
      return prev !== undefined && prev.string !== note.string ? 1 : 0;
    case "backbeat": {
      const beatInBar = Math.floor((tick % a.bar) / a.beat) + 1;
      return onBeat && beatInBar % 2 === 0 ? 1 : 0;
    }
    case "chord-tones":
      return a.lens.chordTonePcs.has(mod12(note.midi)) ? 1 : 0;
  }
}

/**
 * Turn a lens plus pattern, rhythm, direction, accent and picking options
 * into a valid single-track `Score`, one note per slot of the rhythm (quarters
 * 960 ticks, eighths 480, triplets 320, sixteenths 240, quintuplets 192, sextuplets 160).
 *
 * - The lens resolves to an ordered note list (see `resolveLensNotes`).
 * - `up` plays the pattern over the list low to high; `down` plays it over the
 *   list high to low; `up-down` plays up then down without repeating the top
 *   note.
 * - The sequence ends on the root: when its last note is not the root's pitch
 *   class, the lens note nearest in pitch with that class (the lower on a tie)
 *   is appended. The last note is then held to the next bar line (if it
 *   already ends on one it keeps its length), so the score ends on a bar line.
 * - `spider` ignores the lens notes for the pattern itself and plays four
 *   consecutive frets (1-2-3-4) on each string, starting at the lens's lowest
 *   fret (at least 1); the root ending still comes from the lens.
 * - Accents set `Note.accent` to 1: `beat` and `group-start` (patterns made of
 *   single notes, like straight, group by beat), `string-change` (a note on a
 *   different string than the one before), `backbeat` (even beats of the bar),
 *   `chord-tones` (the chord's tones, or the root, third and fifth of the key's
 *   scale), `none`.
 * - Strokes come from `pickSequence` and are set on every beat (`Beat.pick`).
 * - `legato` links same-string neighbours: a rise is a hammer-on (`link:
 *   "hammer"` on the lower note), a fall a pull-off. Picks are still emitted
 *   for every note.
 * - `slides` links the two notes between which the hand moves along a string
 *   longer than a hand (`link: "slideLegato"`), either way, over a hammer or pull.
 *
 * - `rootToRoot` leaves out what lies under the lowest root and over the highest.
 *
 * Failures: `empty-lens` (the lens holds no notes), `unsupported-pattern` (the
 * lens is too small for the pattern, or the time signature or tempo is not
 * usable: the contract has no separate code for that).
 * @public
 */
export function exercise(input: ExerciseInput): Result<Score, ExerciseFailure> {
  const timeSig: TimeSignature = input.timeSig ?? [4, 4];
  if (!Number.isInteger(timeSig[0]) || timeSig[0] < 1 || !UNITS.includes(timeSig[1])) {
    return fail("unsupported-pattern", `time signature ${timeSig[0]}/${timeSig[1]} is not supported`);
  }
  if (!Number.isFinite(input.bpm) || input.bpm <= 0) return fail("unsupported-pattern", `tempo ${input.bpm} is not positive`);

  const resolved = resolveLensNotes(input.lens, input.instrument);
  if (!resolved.ok) return fail("empty-lens", resolved.message ?? "the lens holds no notes");
  const lens = resolved.value;

  let source: LensNote[] = input.rootToRoot === true ? betweenRoots(lens) : lens.notes;
  if (input.pattern === "spider") {
    const spider = spiderNotes(input.instrument, lens);
    if (spider === undefined) return fail("unsupported-pattern", "the neck is too short for a spider");
    source = spider;
  }
  const steps = directed(input, source);
  if (steps.length === 0) return fail("unsupported-pattern", `the lens is too small for ${input.pattern}`);

  const played: LensNote[] = steps.map((s) => source[s.index] as LensNote);
  const flags = steps.map((s) => s.groupStart);
  const last = played[played.length - 1] as LensNote;
  if (mod12(last.midi) !== lens.rootPc) {
    const root = nearestRoot(lens, last.midi);
    if (root !== undefined) {
      played.push(root);
      flags.push(false);
    }
  }

  const slot = SLOT_TICKS[input.rhythm];
  const bar = barTicks(timeSig);
  const beat = beatTicks(timeSig);
  const ticks = played.map((_, i) => i * slot);
  const beatStarts = ticks.flatMap((t, i) => (t % beat === 0 ? [i] : []));
  const strokes = pickSequence(played, { picking: input.picking, beatStarts });
  const accenter: Accenter = {
    rule: input.accent,
    lens,
    bar,
    beat,
    ungrouped: steps.every((_, i) => flags[i] === true),
  };

  const shifts = input.slides === true ? shiftsOf(lens.notes) : undefined;
  const lastEnd = played.length * slot;
  const heldEnd = Math.ceil(lastEnd / bar) * bar;
  const events: ScoreEvent[] = played.map((n, i) => {
    const tick = ticks[i] as number;
    const next = played[i + 1];
    const note: Note = {
      string: n.string,
      fret: n.fret,
      midi: n.midi,
      palmMute: false,
      letRing: false,
      dead: false,
      ghost: false,
      staccato: false,
      accent: accentOf(accenter, tick, n, played[i - 1], flags[i] === true),
      tap: false,
    };
    if (input.legato && next !== undefined && next.string === n.string && next.fret !== n.fret) {
      note.link = next.fret > n.fret ? "hammer" : "pull";
    }
    const shift = shifts?.get(n.string);
    if (shift !== undefined && next !== undefined && next.string === n.string && next.fret !== n.fret && shift.includes(n.fret) && shift.includes(next.fret)) {
      note.link = "slideLegato";
    }
    return {
      tick,
      duration: next === undefined ? heldEnd - tick : slot,
      notes: [note],
      pick: strokes[i] as ScoreEvent["pick"],
    };
  });

  const title = `${input.pattern} exercise, ${input.direction}, ${input.rhythm}`;
  const built = scoreFromEvents(events, {
    title,
    instrument: input.instrument,
    timeSig,
    bpm: input.bpm,
    generator: "exercise",
    key: input.lens.key,
    trackName: "Exercise",
  });
  if (!built.ok) {
    const reason: ExerciseFailure = built.reason === "fret-out-of-range" ? "empty-lens" : "unsupported-pattern";
    return fail(reason, built.message ?? built.reason);
  }
  return built;
}
