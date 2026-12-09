import type { EventSlide, FretEvent, PitchAutomation, Seconds, Semitones, Tick, TempoMap } from "@gt/contracts";
import { ticksToSeconds } from "@gt/timeline";
import { VIBRATO_DEPTH_SEMITONES, VIBRATO_RATE_HZ } from "./constants.js";

type Point = { tick: Tick; semitones: Semitones };

/** A piecewise linear curve at `local`: right-continuous at a vertical step, flat before the first point and after the last. */
function curveAt(points: readonly Point[], local: Tick): Semitones {
  let k = -1;
  for (let i = 0; i < points.length; i++) {
    if ((points[i] as Point).tick <= local) k = i;
    else break;
  }
  const a = points[Math.max(0, k)];
  if (a === undefined) return 0;
  const b = points[k + 1];
  if (k < 0 || b === undefined) return a.semitones;
  return a.semitones + ((b.semitones - a.semitones) * (local - a.tick)) / (b.tick - a.tick);
}

/** The pitch a slide adds at `local` ticks after the event start: a fret is a semitone on one string. */
function slideAt(slide: EventSlide, fret: number, local: Tick): Semitones {
  const from = slide.fromFret - fret;
  const to = slide.toFret - fret;
  if (local >= slide.endTick) return to;
  if (local <= slide.startTick) return from;
  return from + ((to - from) * (local - slide.startTick)) / (slide.endTick - slide.startTick);
}

/**
 * The pitch automation of a sounding (not dead) event, or `undefined` when its
 * pitch never moves: the bend curve in seconds after the event start, a slide's
 * travel added to it, and vibrato.
 *
 * Times are playback seconds (the tempo map divided by `speed`). Bend and
 * slide are musical motion, so they slow with the audio; the vibrato rate
 * does too (`frameAt` counts vibrato cycles in tempo-map seconds, so at
 * `speed` the same cycles take `1 / speed` times as long: `rate * speed` Hz of
 * playback time). With no slide the points are the event's curve one for one,
 * so the automation is exactly the curve that moves the marker (AP-2).
 */
export function automationOf(e: FretEvent, tempo: TempoMap, speed: number, duration: Seconds): PitchAutomation | undefined {
  const start = ticksToSeconds(tempo, e.tick);
  const rel = (local: Tick): Seconds => (ticksToSeconds(tempo, e.tick + local) - start) / speed;
  const curve = e.pitch?.points ?? [];
  let points: PitchAutomation["points"];

  if (e.slide === undefined) {
    points = curve.map((p) => ({ time: rel(p.tick), semitones: p.semitones }));
  } else {
    const slide = e.slide;
    const at = (tick: Tick): Semitones => curveAt(curve, tick) + slideAt(slide, e.fret, tick);
    // The sum of two piecewise linear curves is exact at the union of their breakpoints. The bend's
    // own points keep their order (a vertical step stays a step); the slide's ends are added.
    const have = new Set<Tick>(curve.map((p) => p.tick));
    const merged: Point[] = curve.map((p) => ({
      tick: p.tick,
      semitones: p.semitones + slideAt(slide, e.fret, p.tick),
    }));
    for (const t of [0, slide.startTick, slide.endTick, e.duration]) {
      if (!have.has(t)) {
        have.add(t);
        merged.push({ tick: t, semitones: at(t) });
      }
    }
    merged.sort((x, y) => x.tick - y.tick);
    points = merged.map((p) => ({ time: rel(p.tick), semitones: p.semitones }));
  }

  const bends = points.some((p) => p.semitones !== 0);
  let vibrato: PitchAutomation["vibrato"];
  if (e.vibrato !== undefined) {
    vibrato = {
      depth: VIBRATO_DEPTH_SEMITONES[e.vibrato.depth],
      rate: VIBRATO_RATE_HZ[e.vibrato.depth] * speed,
      startTime: rel(e.vibrato.startTick),
    };
  }
  if (!bends && vibrato === undefined) return undefined;
  if (!bends) points = [{ time: 0, semitones: 0 }, { time: duration, semitones: 0 }];
  return { points, ...(vibrato === undefined ? {} : { vibrato }) };
}

/**
 * The automation cut to the first `duration` seconds of the event: points
 * after the cut are replaced by the curve's value at it, and a vibrato that
 * would start after it is dropped.
 */
export function clipAutomation(a: PitchAutomation, duration: Seconds): PitchAutomation {
  const points: PitchAutomation["points"] = [];
  for (const p of a.points) {
    if (p.time <= duration) {
      points.push(p);
      continue;
    }
    const prev = points[points.length - 1];
    if (prev !== undefined) {
      const f = (duration - prev.time) / (p.time - prev.time);
      points.push({ time: duration, semitones: prev.semitones + (p.semitones - prev.semitones) * f });
    }
    break;
  }
  const keep = a.vibrato !== undefined && a.vibrato.startTime < duration;
  return { points, ...(keep && a.vibrato !== undefined ? { vibrato: a.vibrato } : {}) };
}
