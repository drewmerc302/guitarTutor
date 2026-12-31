import type {
  BackingFailure,
  BackingOptions,
  BackingPlan,
  BassNote,
  ChordSymbol,
  CompingStrum,
  DrumHit,
  DrumPiece,
  DrumStep,
  Groove,
  Instrument,
  Progression,
  Result,
  StrumChar,
  StrumDirection,
  StrumPattern,
  StrumStrike,
  TimeSignature,
  Voicing,
} from "@gt/contracts";
import { pc } from "@gt/theory";
import { barTicks, hand, slotSpans, slotsPerBar } from "../strum/pattern.js";
import { playedBass, playedDrums, type Played } from "./played.js";

/**
 * Most bars a backing plan covers. A longer request (a long progression, or
 * `passes` times the progression length) is cut at this many bars, and
 * `plan.bars` reports the bars actually produced.
 * @public
 */
export const MAX_BACKING_BARS = 1000;

/**
 * Lowest bass note: E1 (MIDI 28). The bass plays the chord root in the octave
 * that puts it between E1 and Eb2 (MIDI 28 to 39).
 */
const BASS_FLOOR = 28;

const DRUM_VELOCITY: Readonly<Record<DrumPiece, readonly [normal: number, accent: number]>> = {
  kick: [0.8, 1],
  snare: [0.75, 0.95],
  hat: [0.5, 0.75],
};
const PIECES: readonly DrumPiece[] = ["kick", "snare", "hat"];

const STRIKE_VELOCITY: Readonly<Record<StrumStrike, number>> = {
  full: 0.75,
  light: 0.5,
  chuck: 0.45,
  palm: 0.6,
  bass: 0.7,
  staccato: 0.7,
  none: 0,
};
const ACCENT_VELOCITY = 0.95;
const BASS_VELOCITY: readonly [normal: number, accent: number] = [0.75, 0.9];

/** A chord's span in the unrolled plan: `index` is the progression chord (and voicing) index. */
interface Segment {
  index: number;
  start: number;
  end: number;
}

function isCompound(meter: TimeSignature): boolean {
  return meter[1] === 8 && meter[0] > 3 && meter[0] % 3 === 0;
}

function beatsPerBar(meter: TimeSignature): number {
  return isCompound(meter) ? meter[0] / 3 : meter[0];
}

function sameMeter(a: TimeSignature, b: TimeSignature): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** Binary search for the segment holding `tick`; segments are contiguous from tick 0. */
function segmentAt(segments: readonly Segment[], tick: number): Segment | undefined {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (!seg) return undefined;
    if (tick < seg.start) hi = mid - 1;
    else if (tick >= seg.end) lo = mid + 1;
    else return seg;
  }
  return undefined;
}

function gridFits(groove: Groove, slots: number): boolean {
  return groove.kick.length === slots && groove.snare.length === slots && groove.hat.length === slots;
}

/** Lowest-pitched string first, as `{ midi }` per sounded string. */
function soundedPitches(voicing: Voicing, instrument: Instrument): number[] {
  const out: number[] = [];
  for (let i = voicing.frets.length - 1; i >= 0; i--) {
    const fret = voicing.frets[i];
    const open = instrument.tuning[i];
    if (fret === null || fret === undefined || open === undefined) continue;
    out.push(open + instrument.capo + fret);
  }
  return out;
}

/** An upstroke plays the highest-pitched strings only: all of up to 3, else the top max(3, n - 2). */
function upstrokeCount(n: number): number {
  return n <= 3 ? n : Math.max(3, n - 2);
}

function strumDirection(symbol: StrumChar, pendulum: StrumDirection): StrumDirection {
  if (symbol === "D" || symbol === "d") return "down";
  if (symbol === "U" || symbol === "u") return "up";
  return pendulum;
}

/** Pitches of one strum in strum order, given the sounded pitches lowest first. */
function strumPitches(symbol: StrumChar, dir: StrumDirection, sounded: readonly number[]): number[] {
  if (symbol === "b") return sounded.slice(0, 1);
  if (dir === "down") return [...sounded];
  return sounded.slice(sounded.length - upstrokeCount(sounded.length)).reverse();
}

function bassMidi(chord: ChordSymbol): number {
  const root = pc(chord.root);
  return BASS_FLOOR + ((((root - BASS_FLOOR) % 12) + 12) % 12);
}

function patternFits(p: StrumPattern): boolean {
  const expected = slotsPerBar(p);
  return (
    Number.isInteger(expected) && expected >= 1 && p.bars.length > 0 && p.bars.every((b) => b.length === expected)
  );
}

/**
 * Turn a chord progression and a groove into a deterministic backing plan in
 * ticks (960 per quarter): drum hits, comping strums over the supplied
 * voicings, and root bass.
 *
 * - Time: `chord.beats` are beats of the meter (a 6/8 beat is a dotted
 *   quarter). A pass of the progression takes whole bars (the last chord is
 *   held to the end of its bar); `opts.passes` (default 1) repeats it. The
 *   plan is cut at {@link MAX_BACKING_BARS} bars. Chords with a non-positive
 *   or non-finite length are skipped (their voicing is unused); if none
 *   remain the result is `empty-progression`.
 * - Drums: every non-zero step of the groove grids becomes a hit in every
 *   bar (step 2 is an accent). Swing applies to 4/4 and 3/4 only; a 6/8
 *   groove is always straight (BK-5).
 * - Comping: `opts.strum` is rendered bar by bar (a multi-bar pattern cycles).
 *   Each contact slot becomes one strum of the voicing of the chord sounding
 *   at that tick. At every chord change (including the first chord of each
 *   pass) whose tick has no contact slot, one extra `full` strum of the new
 *   voicing is inserted at the change tick, with the direction the pendulum
 *   gives for a slot there (down if the change falls between slots), lasting
 *   to the next contact slot, the chord end or the bar end (BK-3). Strings and direction follow the
 *   strum rules (down plays low to high, up the top few strings high to low,
 *   `b` the lowest string only). A strum ends at its slot end, the chord end
 *   or the bar end, whichever comes first. A voicing that sounds no string
 *   plays nothing. A strum pattern's swing is ignored in 6/8 as well.
 * - Bass (v1): the chord ROOT (never the slash bass note) in the octave from
 *   E1 (MIDI 28) up to Eb2 (MIDI 39), struck on each kick hit and at every
 *   chord change even where the groove has no kick (a kick on a change is one
 *   note); held until the next strike, the chord end or the bar end (BK-2, BK-3).
 * - Played: with `opts.played` the drums and the bass are those of a band
 *   (played.ts): the groove with soft hits between the beats, ghost notes, an
 *   open hat and fills, roots with fifths and steps into the next chord, and
 *   times up to 11 ticks late. The comping is as without it.
 * - Seed: sets the unevenness of a played plan and nothing else. Equal inputs
 *   always give equal plans (BK-4).
 *
 * Failures: `empty-progression`; `meter-mismatch` when the groove, the
 * comping pattern or the progression disagree on the meter, or a groove grid
 * or strum bar does not have one entry per slot of the bar;
 * `voicing-count-mismatch` when `opts.voicings` is not one per progression
 * chord. Pure; inputs are not mutated.
 * @public
 */
export function backing(
  progression: Progression,
  groove: Groove,
  opts: BackingOptions,
): Result<BackingPlan, BackingFailure> {
  const { chords } = progression;
  if (chords.length === 0) return { ok: false, reason: "empty-progression" };

  const meter = progression.meter;
  if (!sameMeter(meter, groove.meter) || !sameMeter(meter, opts.strum.meter)) {
    return { ok: false, reason: "meter-mismatch", message: "progression, groove and strum pattern need one meter" };
  }
  const bt = barTicks(meter);
  const bpb = beatsPerBar(meter);
  const perBar = slotsPerBar(groove);
  if (!Number.isInteger(bt) || bt < 1 || !Number.isInteger(bpb) || bpb < 1) {
    return { ok: false, reason: "meter-mismatch", message: "unsupported meter" };
  }
  if (!Number.isInteger(perBar) || !gridFits(groove, perBar)) {
    return { ok: false, reason: "meter-mismatch", message: "groove grids do not fit the bar" };
  }
  if (!patternFits(opts.strum)) {
    return { ok: false, reason: "meter-mismatch", message: "strum pattern bars do not fit the bar" };
  }
  if (opts.voicings.length !== chords.length) {
    return {
      ok: false,
      reason: "voicing-count-mismatch",
      message: `${chords.length} chords but ${opts.voicings.length} voicings`,
    };
  }

  // One pass of the progression, as ticks from the start of the pass.
  const beatTicks = bt / bpb;
  const pass: { index: number; start: number }[] = [];
  let beatPos = 0;
  chords.forEach((c, index) => {
    if (!Number.isFinite(c.beats) || c.beats <= 0) return;
    pass.push({ index, start: Math.round(beatPos * beatTicks) });
    beatPos += c.beats;
  });
  if (pass.length === 0) return { ok: false, reason: "empty-progression" };
  const passBars = Math.max(1, Math.ceil(Math.round(beatPos * beatTicks) / bt));
  const passTicks = passBars * bt;

  const wantedPasses = opts.passes === undefined || Number.isNaN(opts.passes) ? 1 : Math.max(1, Math.floor(opts.passes));
  const bars = Math.min(MAX_BACKING_BARS, passBars * Math.min(wantedPasses, Math.ceil(MAX_BACKING_BARS / passBars)));
  const totalTicks = bars * bt;
  const passCount = Math.ceil(bars / passBars);

  const segments: Segment[] = [];
  for (let p = 0; p < passCount; p++) {
    pass.forEach((c, i) => {
      const start = p * passTicks + c.start;
      const end = Math.min(totalTicks, p * passTicks + (pass[i + 1]?.start ?? passTicks));
      if (end > start) segments.push({ index: c.index, start, end });
    });
  }

  const effectiveSwing = isCompound(meter) ? 50 : groove.swing;
  const drumSpans = slotSpans(
    { meter, slotsPerBeat: groove.slotsPerBeat, swing: effectiveSwing, bars: [], tripletHand: "alternate" },
    perBar,
  );
  const strum: StrumPattern = { ...opts.strum, swing: isCompound(meter) ? 50 : opts.strum.swing };
  const strumPerBar = slotsPerBar(strum);
  const strumSpans = slotSpans(strum, strumPerBar);
  const h = hand(strum);

  const drums: DrumHit[] = [];
  const comping: CompingStrum[] = [];
  const kicks: { tick: number; step: DrumStep }[] = [];
  const grids: Readonly<Record<DrumPiece, readonly DrumStep[]>> = {
    kick: groove.kick,
    snare: groove.snare,
    hat: groove.hat,
  };
  const soundedCache = new Map<number, number[]>();

  for (let b = 0; b < bars; b++) {
    const barStart = b * bt;
    const barEnd = barStart + bt;

    for (let j = 0; j < perBar; j++) {
      const span = drumSpans[j];
      if (!span) continue;
      const tick = barStart + span.offset;
      for (const piece of PIECES) {
        const step = grids[piece][j] ?? 0;
        if (step === 0) continue;
        const [normal, accent] = DRUM_VELOCITY[piece];
        drums.push({ tick, piece, velocity: step === 2 ? accent : normal });
        if (piece === "kick") kicks.push({ tick, step });
      }
    }

    const patternBar = b % strum.bars.length;
    const contactTicks: number[] = [];
    for (let j = 0; j < strumPerBar; j++) {
      const cs = h.slots[patternBar * strumPerBar + j];
      const cspan = strumSpans[j];
      if (cs?.contact && cspan) contactTicks.push(barStart + cspan.offset);
    }
    for (let j = 0; j < strumPerBar; j++) {
      const slot = h.slots[patternBar * strumPerBar + j];
      const span = strumSpans[j];
      if (!slot || !span || !slot.contact) continue;
      const tick = barStart + span.offset;
      const seg = segmentAt(segments, tick);
      const voicing = seg ? opts.voicings[seg.index] : undefined;
      if (!seg || !voicing) continue;
      let sounded = soundedCache.get(seg.index);
      if (!sounded) {
        sounded = soundedPitches(voicing, opts.instrument);
        soundedCache.set(seg.index, sounded);
      }
      if (sounded.length === 0) continue;
      const dir = strumDirection(slot.symbol, slot.dir);
      comping.push({
        tick,
        duration: Math.min(span.length, seg.end - tick, barEnd - tick),
        dir,
        strike: slot.strike,
        midi: strumPitches(slot.symbol, dir, sounded),
        velocity: slot.accent ? ACCENT_VELOCITY : STRIKE_VELOCITY[slot.strike],
      });
    }

    // Chord change with no contact slot exactly at its tick: insert one strum there (J24).
    for (const seg of segments) {
      if (seg.start < barStart || seg.start >= barEnd) continue;
      const tick = seg.start;
      if (contactTicks.includes(tick)) continue;
      const voicing = opts.voicings[seg.index];
      if (!voicing) continue;
      let sounded = soundedCache.get(seg.index);
      if (!sounded) {
        sounded = soundedPitches(voicing, opts.instrument);
        soundedCache.set(seg.index, sounded);
      }
      if (sounded.length === 0) continue;
      let dir: StrumDirection = "down";
      for (let j = 0; j < strumPerBar; j++) {
        if (barStart + (strumSpans[j]?.offset ?? -1) === tick) {
          dir = h.slots[patternBar * strumPerBar + j]?.dir ?? "down";
        }
      }
      const nextContact = contactTicks.find((t) => t > tick) ?? barEnd;
      comping.push({
        tick,
        duration: Math.min(nextContact, seg.end, barEnd) - tick,
        dir,
        strike: "full",
        midi: strumPitches("D", dir, sounded),
        velocity: STRIKE_VELOCITY.full,
      });
    }
  }
  comping.sort((a, b) => a.tick - b.tick);

  if (opts.played !== undefined) {
    const { firstBar } = opts.played;
    const played: Played = {
      groove,
      compound: isCompound(meter),
      bars,
      barTicks: bt,
      beatTicks,
      steps: drumSpans.map((s) => s.offset),
      sixteenthSwing: strum.slotsPerBeat === 4 ? strum.swing : 50,
      form: { bars: passBars, first: Number.isInteger(firstBar) && firstBar > 0 ? firstBar % passBars : 0 },
      spans: segments.flatMap(({ index, start, end }) => {
        const chord = chords[index]?.chord;
        return chord === undefined ? [] : [{ chord, start, end }];
      }),
      seed: opts.seed,
    };
    return { ok: true, value: { ppq: 960, meter: [meter[0], meter[1]], bars, drums: playedDrums(played), comping, bass: playedBass(played) } };
  }

  // Bass strikes: every kick, plus every chord change (J24). A kick on a change is one note.
  const strikes = new Map<number, DrumStep>();
  for (const seg of segments) strikes.set(seg.start, 1);
  for (const kick of kicks) strikes.set(kick.tick, kick.step);
  const strikeTicks = [...strikes.keys()].sort((a, b) => a - b);
  const bass: BassNote[] = [];
  strikeTicks.forEach((tick, i) => {
    const seg = segmentAt(segments, tick);
    const chord = seg ? chords[seg.index]?.chord : undefined;
    if (!seg || !chord) return;
    const barEnd = (Math.floor(tick / bt) + 1) * bt;
    const next = strikeTicks[i + 1] ?? barEnd;
    const [normal, accent] = BASS_VELOCITY;
    bass.push({
      tick,
      duration: Math.min(next, seg.end, barEnd) - tick,
      midi: bassMidi(chord),
      velocity: strikes.get(tick) === 2 ? accent : normal,
    });
  });

  return { ok: true, value: { ppq: 960, meter: [meter[0], meter[1]], bars, drums, comping, bass } };
}
