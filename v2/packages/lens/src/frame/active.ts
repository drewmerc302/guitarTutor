import type {
  ActiveBend,
  ActiveMarker,
  BendAmount,
  BendPhase,
  EventFlags,
  FretEvent,
  Fretted,
  PitchCurve,
  Semitones,
  Tick,
} from "@gt/contracts";
import { clone } from "../resolve/shared.js";
import { NEIGHBOUR_DEFLECTION_CAP, VIBRATO_DEPTH, VIBRATO_RATE_HZ } from "./constants.js";
import type { Labeller } from "./labels.js";
import type { TimelineIndex } from "./timeline-index.js";

type Point = PitchCurve["points"][number];

/** Index of the last point at or before `local`, or -1 when `local` is before the first point. */
function segmentOf(points: readonly Point[], local: Tick): number {
  let k = -1;
  for (let i = 0; i < points.length; i++) {
    if ((points[i] as Point).tick <= local) k = i;
    else break;
  }
  return k;
}

/**
 * The curve's value at `local` ticks after the event start: linear between
 * points, right-continuous at a vertical step (two points on one tick give
 * the later value), held flat before the first and after the last point.
 */
export function curveAt(curve: PitchCurve, local: Tick): Semitones {
  const pts = curve.points;
  const k = segmentOf(pts, local);
  const a = pts[Math.max(0, k)];
  if (a === undefined) return 0;
  const b = pts[k + 1];
  if (k < 0 || b === undefined) return a.semitones;
  return a.semitones + ((b.semitones - a.semitones) * (local - a.tick)) / (b.tick - a.tick);
}

/**
 * Phase at `local`: `rising` or `falling` on a sloped stretch; on a flat one,
 * `pre` while the curve has not moved yet (a pre-bend held at its start
 * value, or the wait before a delayed bend) and `held` after it has.
 */
export function phaseAt(curve: PitchCurve, local: Tick): BendPhase {
  const pts = curve.points;
  const k = Math.max(0, segmentOf(pts, local));
  const a = pts[k];
  const b = pts[k + 1];
  if (a !== undefined && b !== undefined && b.semitones !== a.semitones) {
    return b.semitones > a.semitones ? "rising" : "falling";
  }
  const first = pts[0]?.semitones ?? 0;
  for (let i = 0; i <= k; i++) if ((pts[i] as Point).semitones !== first) return "held";
  return "pre";
}

/** The curve's peak: the value farthest from 0 (the first such on a tie). */
export function peakOf(curve: PitchCurve): Semitones {
  let peak = 0;
  for (const p of curve.points) if (Math.abs(p.semitones) > Math.abs(peak)) peak = p.semitones;
  return peak;
}

const AMOUNTS: readonly [Semitones, BendAmount][] = [
  [0.5, "1/4"],
  [1, "1/2"],
  [2, "full"],
  [3, "1 1/2"],
  [4, "2"],
];

/** A bend's size the way guitarists name it (FR-17); `other` for any other size. */
export function amountOf(target: Semitones): BendAmount {
  for (const [s, name] of AMOUNTS) if (Math.abs(target - s) < 1e-9) return name;
  return "other";
}

function samePoints(a: PitchCurve | undefined, b: PitchCurve | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.points.length !== b.points.length) return false;
  return a.points.every((p, i) => p.tick === b.points[i]?.tick && p.semitones === b.points[i]?.semitones);
}

/** Two events that start together with the same curve move together (a double-stop bend or chord slide). */
export function movesWith(a: FretEvent, b: FretEvent): boolean {
  return a.tick === b.tick && samePoints(a.pitch, b.pitch);
}

/** The bend target of an event: the peak of its curve, or 0 when it has none. */
export function targetOf(e: FretEvent): Semitones {
  return e.pitch === undefined ? 0 : peakOf(e.pitch);
}

function flagsOf(f: EventFlags): EventFlags {
  return {
    palmMute: f.palmMute,
    letRing: f.letRing,
    dead: f.dead,
    ghost: f.ghost,
    staccato: f.staccato,
    ...(f.harmonic === undefined ? {} : { harmonic: clone(f.harmonic) }),
    accent: f.accent,
  };
}

const fraction = (x: number): number => x - Math.floor(x);

/** Derived fractions are rounded to 1e-6 (and -0 to 0) so frames do not depend on float order of operations. */
export const quantise = (x: number): number => {
  const q = Math.round(x * 1e6) / 1e6;
  return q === 0 ? 0 : q;
};

/** Rounds half away from zero, so -0.5 and 0.5 mirror each other (`Math.round` rounds halves up). */
export const roundAway = (x: number): number => (x < 0 ? -Math.round(-x) : Math.round(x)) + 0;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * The deflection cap of a bent event: present when another sounding event
 * sits on a neighbouring string within one fret of it, or sounds the bend's
 * target pitch there (a unison bend, 02 section 11); events moving with it
 * (same start, same curve) do not count.
 */
function capOf(e: FretEvent, target: Semitones, active: readonly number[], ix: TimelineIndex): number | undefined {
  const goal = e.midi + roundAway(target);
  for (const j of active) {
    const o = ix.events[j] as FretEvent;
    if (o === e || Math.abs(o.string - e.string) !== 1 || movesWith(o, e)) continue;
    if (Math.abs(o.fret - e.fret) <= 1 || o.midi === goal) return NEIGHBOUR_DEFLECTION_CAP;
  }
  return undefined;
}

/**
 * The state of active event `i` at tick `t` (03 section 6.2 steps 3 and 4).
 * `active` lists every event active at `t`, for the deflection cap.
 */
export function activeMarker(
  i: number,
  t: Tick,
  active: readonly number[],
  ix: TimelineIndex,
  frets: number,
  labels: Labeller,
): ActiveMarker {
  const e = ix.events[i] as FretEvent;
  const local = t - e.tick;
  const exact = e.duration > 0 ? clamp(local / e.duration, 0, 1) : 0;
  // quantising must not round an active marker up to 1 (progress < 1 while it shows)
  const progress = exact < 1 ? Math.min(quantise(exact), 1 - 1e-6) : 1;
  const raw = e.pitch === undefined ? 0 : curveAt(e.pitch, local);
  const pitchOffset = quantise(raw);

  let bend: ActiveBend | undefined;
  const target = targetOf(e);
  if (e.pitch !== undefined && target !== 0) {
    const shift = roundAway(target);
    const ghost = { string: e.string, fret: clamp(e.fret + shift, 0, frets), label: labels.degree(e.midi + shift) };
    bend = { phase: phaseAt(e.pitch, local), target, ghost, amount: amountOf(target) };
    const cap = capOf(e, target, active, ix);
    if (cap !== undefined) bend.deflectionCap = cap;
  }

  let vibrato: ActiveMarker["vibrato"];
  if (e.vibrato !== undefined) {
    const start = e.tick + e.vibrato.startTick;
    const q = t < start ? 0 : quantise(fraction((ix.seconds(t) - ix.seconds(start)) * VIBRATO_RATE_HZ[e.vibrato.depth]));
    const phase = q >= 1 ? 0 : q;
    vibrato = { phase, depth: VIBRATO_DEPTH[e.vibrato.depth] };
  }

  let slide: ActiveMarker["slide"];
  if (e.slide !== undefined) {
    const span = e.slide.endTick - e.slide.startTick;
    const st = span > 0 ? quantise(clamp((local - e.slide.startTick) / span, 0, 1)) : local >= e.slide.startTick ? 1 : 0;
    slide = { fromFret: e.slide.fromFret, toFret: e.slide.toFret, t: st };
  }

  let linkFrom: Fretted | undefined;
  const prev = ix.events[ix.prevSame[i] ?? -1];
  if (prev !== undefined && (e.via === "hammer" || e.via === "pull" || e.via === "slide")) {
    linkFrom = { string: prev.string, fret: prev.fret };
  }

  return {
    eventId: e.id,
    string: e.string,
    fret: e.fret,
    ...(e.finger === undefined ? {} : { finger: e.finger }),
    via: e.via,
    progress,
    pitchOffset,
    ...(bend === undefined ? {} : { bend }),
    ...(vibrato === undefined ? {} : { vibrato }),
    ...(slide === undefined ? {} : { slide }),
    ...(linkFrom === undefined ? {} : { linkFrom }),
    ...(ix.trill[i] === true ? { trill: true } : {}),
    labels: {
      degree: labels.degree(e.midi),
      note: labels.note(e.midi),
      sounding: labels.degree(e.midi + roundAway(pitchOffset)),
    },
    flags: flagsOf(e.flags),
  };
}
