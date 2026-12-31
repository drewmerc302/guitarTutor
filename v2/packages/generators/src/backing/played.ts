import type { BassNote, ChordSymbol, DrumHit, DrumPiece, DrumStep, Groove } from "@gt/contracts";
import { chordPcs, pc } from "@gt/theory";

/** A chord's span in ticks. */
interface Span {
  chord: ChordSymbol;
  start: number;
  end: number;
}

/** What {@link playedDrums} and {@link playedBass} play from: a groove laid out in bars. All times are ticks. */
export interface Played {
  groove: Groove;
  /** Whether a beat is a dotted quarter. */
  compound: boolean;
  bars: number;
  barTicks: number;
  beatTicks: number;
  /** Start of each step of the groove within its bar. */
  steps: readonly number[];
  /** Swing of the sixteenths of what plays along, percent; 50 is straight. */
  sixteenthSwing: number;
  /** Bars of one pass of the progression, and which of them the plan starts with. */
  form: { bars: number; first: number };
  /** The chords, one after the other from tick 0. */
  spans: readonly Span[];
  seed: number;
}

/** General MIDI keys of the pieces a fill, an open hat and a crash are played on. */
const KEY = { openHat: 46, highTom: 48, lowTom: 45, crash: 49 } as const;

/** A hand is this much off, either way, in how hard it plays. */
const UNEVEN = 0.05;
/** And this many ticks late at most (a tick is about half a millisecond). Never early: a hit stays in its bar. */
const LATE = 6;
/** The snare on the backbeat lies back by this much more. */
const LAID_BACK = 5;

/** The lowest and highest note of the bass: E1 to Eb2. */
const [LOWEST, HIGHEST] = [28, 39];
/** The part of the time to the next note that a note of the bass sounds. */
const HELD = 0.93;

/** A number from 0 to 1 that is always the same for the same bar, tick and use: bars can be played from anywhere and sound alike. */
function chance(seed: number, bar: number, tick: number, use: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  for (const v of [bar, tick, use]) {
    h = Math.imul(h ^ (v + 0x7ed55d16), 0xc2b2ae35);
    h ^= h >>> 15;
  }
  h = Math.imul(h, 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

const isAccent = (step: DrumStep): boolean => step === 2;
/** A groove without an accent is a quiet one: no toms, no crash, no steps between the chords. */
const isGentle = (g: Groove): boolean => !g.kick.some(isAccent) && !g.snare.some(isAccent);

/** The last bar of a form is filled: over the toms when the form is long, else with two hits on the snare. Every eighth bar of a long form leads on in the small way too. */
function fillOf(p: Played, formBar: number): "toms" | "small" | undefined {
  if (p.form.bars < 4) return undefined;
  if (formBar === p.form.bars - 1) return p.form.bars >= 8 && !isGentle(p.groove) ? "toms" : "small";
  return formBar % 8 === 7 ? "small" : undefined;
}

/** Where a beat is divided for a fill or a ghost note, from its start: in three where the groove swings or the meter is compound, else in four. */
function parts(p: Played): number[] {
  const { beatTicks: beat, groove, sixteenthSwing } = p;
  if (p.compound) return [0, beat / 3, (2 * beat) / 3];
  if (groove.swing > 50) return [0, Math.round(beat / 3), offBeat(p)];
  const pair = Math.round(((beat / 2) * sixteenthSwing) / 100);
  return [0, pair, beat / 2, beat / 2 + pair];
}

/** Where the last eighth of a beat starts, from the start of the beat. */
function offBeat({ beatTicks, compound, groove }: Played): number {
  if (compound) return (2 * beatTicks) / 3;
  return Math.round((beatTicks * groove.swing) / 100);
}

/** The drums as a hand plays them: the groove, with soft hits between the beats, ghost notes, an open hat, and a fill at the end of the form. */
export function playedDrums(p: Played): DrumHit[] {
  const { groove, barTicks, beatTicks } = p;
  const perBeat = groove.slotsPerBeat;
  const gentle = isGentle(groove);
  const quiet = gentle ? 0.85 : 1;
  const division = parts(p);
  const out: DrumHit[] = [];

  for (let b = 0; b < p.bars; b++) {
    const formBar = (b + p.form.first) % p.form.bars;
    const hit = (piece: DrumPiece, tick: number, velocity: number, key?: number, late = 0): void => {
      const use = key ?? { kick: 1, snare: 2, hat: 3 }[piece];
      // The first beat of a bar is where the others meet.
      const off = tick === 0 ? 0 : late + Math.floor(chance(p.seed, formBar, tick, use) * LATE);
      const uneven = 1 + (2 * chance(p.seed, formBar, tick, use + 200) - 1) * UNEVEN;
      out.push({ tick: b * barTicks + tick + off, piece, velocity: Math.min(1, velocity * uneven * quiet), ...(key === undefined ? {} : { key }) });
    };

    const fill = fillOf(p, formBar);
    const lastBeat = barTicks - beatTicks;
    const filled = fill === undefined ? [] : fill === "toms" ? division : division.slice(-2);
    // From here on the hands are busy with the fill.
    const handsFree = fill === undefined ? barTicks : lastBeat + (filled[0] as number);
    const opens = fill === undefined && formBar % 4 === 3 ? lastBeat + offBeat(p) : undefined;

    p.steps.forEach((tick, j) => {
      const onBeat = j % perBeat === 0;
      const [kick, snare, hat] = [groove.kick[j] ?? 0, groove.snare[j] ?? 0, groove.hat[j] ?? 0];
      if (kick !== 0) hit("kick", tick, isAccent(kick) ? 0.95 : onBeat ? 0.85 : 0.8);
      if (tick >= handsFree) return;
      if (snare !== 0) hit("snare", tick, isAccent(snare) ? 0.93 : onBeat ? 0.72 : 0.25, undefined, onBeat ? LAID_BACK : 0);
      if (hat === 0) return;
      if (tick === opens) hit("hat", tick, 0.6, KEY.openHat);
      else {
        // Between two beats the hat is soft, unless it plays only there; the eighth among sixteenths is less so.
        const alone = (groove.hat[j - (j % perBeat)] ?? 0) === 0;
        hit("hat", tick, isAccent(hat) ? 0.74 : onBeat || alone ? 0.62 : perBeat === 4 && j % 4 === 2 ? 0.42 : 0.3);
      }
    });

    // A ghost note a step before the next beat, after every backbeat of every other bar.
    if (perBeat === 2 && !p.compound && groove.meter[0] === 4 && formBar % 2 === 1) {
      const ghost = division[division.length === 4 ? 3 : 1] as number;
      p.steps.forEach((tick, j) => {
        if (isAccent(groove.snare[j] ?? 0) && tick + ghost < handsFree) hit("snare", tick + ghost, 0.22);
      });
    }

    if (fill === "small") filled.forEach((at, i) => hit("snare", lastBeat + at, 0.5 + 0.2 * i));
    if (fill === "toms") {
      const pieces = filled.length === 4 ? ([undefined, undefined, KEY.highTom, KEY.lowTom] as const) : ([undefined, KEY.highTom, KEY.lowTom] as const);
      filled.forEach((at, i) => hit("snare", lastBeat + at, i === 0 ? 0.8 : 0.87, pieces[i]));
    }
    if (formBar === 0 && fillOf(p, p.form.bars - 1) === "toms") hit("hat", 0, 0.7, KEY.crash);
  }
  return out.sort((x, y) => x.tick - y.tick);
}

/** A root in the octave of the bass. */
const low = (root: ChordSymbol["root"]): number => LOWEST + ((((pc(root) - LOWEST) % 12) + 12) % 12);

/** The fifth of a chord, a diminished or raised one where it has no other, under the root where it would be too high; the root of a chord that has none. */
function fifthOf(chord: ChordSymbol): number {
  const root = low(chord.root);
  const tones = chordPcs({ root: chord.root, quality: chord.quality });
  const up = [7, 6, 8].find((i) => tones.includes(((pc(chord.root) + i) % 12) as (typeof tones)[number])) ?? 0;
  return root + up > HIGHEST ? root + up - 12 : root + up;
}

/** The bass as it is played under the groove: the root with the kick and at every chord, the fifth late in the bar, and a step into the chord that comes. */
export function playedBass(p: Played): BassNote[] {
  const { groove, barTicks, beatTicks, spans } = p;
  const total = p.bars * barTicks;
  const gentle = isGentle(groove);
  const off = offBeat(p);
  const spanAt = (tick: number): Span | undefined => spans.find((s) => tick >= s.start && tick < s.end);
  const notes = new Map<number, { midi: number; velocity: number }>();

  for (let b = 0; b < p.bars; b++) {
    const bar = b * barTicks;
    const kicks = p.steps.filter((_, j) => (groove.kick[j] ?? 0) !== 0).map((t) => bar + t);
    const fifthAt = kicks.filter((t) => t >= bar + barTicks / 2 && spans.every((s) => s.start !== t)).pop();
    for (const t of kicks) {
      const chord = spanAt(t)?.chord;
      if (chord === undefined) continue;
      const fifth = t === fifthAt && !gentle;
      notes.set(t, { midi: fifth ? fifthOf(chord) : low(chord.root), velocity: t === bar ? 0.92 : fifth ? 0.8 : 0.76 });
    }
    for (const s of spans) if (s.start >= bar && s.start < bar + barTicks) notes.set(s.start, { midi: low(s.chord.root), velocity: 0.92 });
    if (gentle) continue;

    // A light note that leads into the middle of a bar of four.
    const middle = bar + 2 * beatTicks;
    const lead = bar + beatTicks + off;
    const span = spanAt(lead);
    if (!p.compound && groove.meter[0] === 4 && groove.slotsPerBeat === 2 && kicks.includes(middle) && span !== undefined && span.end > middle && !notes.has(lead)) {
      notes.set(lead, { midi: low(span.chord.root), velocity: 0.62 });
    }

    // The last eighth before a bar line or a chord leads into it: from a half step under it, or over it where the bass goes no lower.
    for (const end of new Set([...spans.map((s) => s.end).filter((t) => t > bar && t < bar + barTicks), bar + barTicks])) {
      const at = end - beatTicks + off;
      const now = spanAt(at);
      const next = spanAt(end % total);
      if (now === undefined || next === undefined || end - now.start < 2 * beatTicks) continue;
      const [from, to] = [low(now.chord.root), low(next.chord.root)];
      notes.set(at, { midi: from === to ? to : to > LOWEST ? to - 1 : to + 1, velocity: 0.68 });
    }
  }

  const ticks = [...notes.keys()].sort((x, y) => x - y);
  return ticks.map((tick, i) => {
    const { midi, velocity } = notes.get(tick) as { midi: number; velocity: number };
    const b = Math.floor(tick / barTicks);
    const inBar = tick - b * barTicks;
    const formBar = (b + p.form.first) % p.form.bars;
    const late = inBar === 0 ? 0 : Math.floor(chance(p.seed, formBar, inBar, 4) * LATE);
    const end = Math.min(ticks[i + 1] ?? total, spanAt(tick)?.end ?? total, (b + 1) * barTicks);
    const uneven = 1 + (2 * chance(p.seed, formBar, inBar, 204) - 1) * UNEVEN;
    return { tick: tick + late, duration: Math.max(1, Math.round((end - tick) * HELD) - late), midi, velocity: Math.min(1, velocity * uneven * (gentle ? 0.85 : 1)) };
  });
}
