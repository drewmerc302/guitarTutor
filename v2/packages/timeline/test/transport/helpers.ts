import type { ScoreEvent, Timeline } from "@gt/contracts";
import { buildScore, compileOk, note } from "../compile/helpers.js";

const Q = 960;

/**
 * Four 4/4 bars (15,360 ticks) at the given tempo with one quarter note per beat for the first
 * two bars; beat 2 of bar 0 is a two-note chord. Eight groups, at ticks 0, 960, ..., 6,720.
 */
export function quarterTimeline(bpm = 60, confidenceTiming = 1): Timeline {
  const events: ScoreEvent[] = [];
  for (let i = 0; i < 8; i++) {
    const notes = [note(3, i)];
    if (i === 1) notes.push(note(4, 2));
    events.push({ tick: i * Q, duration: Q, notes });
  }
  const score = buildScore(events, { bpm, bars: 4 });
  const trackId = score.tracks[0]?.id ?? "";
  const result = compileOk(score, trackId);
  return { ...result, confidence: { sequence: 1, timing: confidenceTiming, articulation: 1 } };
}

/** Like `quarterTimeline(60)`, but bars 2 and 3 play at 120 bpm (tempo change at tick 7,680). */
export function tempoChangeTimeline(): Timeline {
  const events: ScoreEvent[] = [];
  for (let i = 0; i < 8; i++) events.push({ tick: i * Q, duration: Q, notes: [note(3, i)] });
  const score = buildScore(events, { bpm: 60, bars: 4 });
  const mb = score.masterBars[2];
  if (mb === undefined) throw new Error("no master bar 2");
  mb.tempoChanges = [{ tick: 0, bpm: 120 }];
  const trackId = score.tracks[0]?.id ?? "";
  return compileOk(score, trackId);
}

/** Recursively freezes a value so that any mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
