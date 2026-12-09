/**
 * Clocks and transport (03 section 5.2, 02 section 5.4): a pure reducer over a metric clock
 * (audio time through the tempo map, scaled by speed) and a step clock (one event group per
 * action), with loop, count-in, speed and seek.
 *
 * Model. While playing in metric mode the position is derived, never accumulated: it is the
 * tempo-map time of `anchor.tick`, plus the audio time elapsed since `anchor.audioTime`
 * multiplied by `speed`, converted back to a tick, then folded into the loop. Any action that
 * changes how the position evolves (speed, loop, seek, step, pause) first re-anchors at the
 * position it has now, so the position never jumps and a thousand loop wraps carry no more
 * rounding error than one.
 *
 * Count-in. A count-in is a negative-tick prelude: when play starts at tick 0 (a fresh start,
 * a seek to the first bar, or a restart after the end), the anchor tick is `-countIn` bars,
 * where one bar is the length of bar 0 and the prelude runs at the first tempo. It plays only
 * at tick 0, so seeking elsewhere, resuming from a pause, and loop wraps never count in; a pause
 * inside a count-in keeps its negative tick and resumes it. Step mode has no count-in.
 *
 * Step-mode motion (J29, 02 section 5.4). After a `step` or `seek` at audio time T that lands on a
 * group, `positionAt` plays the group's bend or slide out at nominal tempo: the tick is the
 * anchor tick (the group tick) plus the seconds elapsed since T, at speed 1 (the speed setting
 * never applies), through the tempo map, clamped to one tick before the next group (or before
 * the end of the piece) so the group's final state holds. A step position that no action landed
 * (the initial state, a `setMode` to step) has nothing to play and stays on its tick. `state.tick` stays the group tick and
 * `step` reads it, never the moving position.
 *
 * Step mode never advances by the clock: `play` is a no-op (`playing` stays false), `tick` changes
 * nothing, and the position moves by `step` and `seek` alone (`setMode` to step pauses and
 * keeps the position, never inside a count-in).
 *
 * Purity. No action mutates the state or the action. Every call returns a new state; states are
 * frozen (their `anchor` and `loop` too). `timing` is deep-frozen once by `initialTransport`
 * (copied from the timeline, so the timeline itself is never frozen) and shared by reference
 * between states, which keeps each transition O(1) in the size of the piece.
 *
 * Clamps (no failure value: the contract has none). Speed is clamped to 0.25..1 and count-in
 * to 0, 1 or 2 bars; a NaN keeps the current value. Loop points snap to bar or group
 * boundaries (`a` down, `b` up); a loop that is empty or invalid after snapping is removed.
 * Seeks clamp into the piece.
 *
 * Beats. A beat is the counted pulse of each unrolled bar's time signature, in `timing.beatTicks`:
 * 960 ticks in simple x/4 and x/2, 480 in simple x/8, 1,440 (dotted quarter) in compound meters.
 * A meter is compound when its numerator is divisible by 3 and greater than 3 over a unit of 8
 * (6/8, 9/8, 12/8); the same rule over 16 gives 720 (compound) and 240 (simple). Any other unit
 * counts quarters (960). Count-in beats use bar 0's `beatTicks`.
 *
 * Non-finite audio time. An action whose `audioTime` is NaN or infinite returns the input state
 * unchanged (it can never be anchored on), and `positionAt` with such a time returns the position
 * at the anchor, as if no time had elapsed.
 *
 * Play inside a loop. `play` while a loop is set and the tick is at or past the loop's B starts
 * from A (also after the end of the piece). A tick before A is left alone: play runs up to B
 * and wraps, as it does mid-loop.
 *
 * Latency offset (02 section 5.4) is a host concern: the host passes `audioTime - offset` to
 * `positionAt`; the transport applies no offset.
 */

import type {
  ClockMode,
  CountInBars,
  LoopRange,
  SeekTarget,
  Tick,
  Timeline,
  TransportAction,
  TransportOptions,
  TransportPosition,
  TransportState,
  TransportTiming,
} from "@gt/contracts";
import { secondsToTicks, ticksToSeconds } from "../compile/index.js";
import { PPQ } from "../compile/tempo.js";

/** Anchor audio time of a step-mode position that has no motion to play (no step or seek landed it). */
const NO_MOTION = Number.MAX_VALUE;
const MIN_SPEED = 0.25;
const MAX_SPEED = 1;
/** Timing confidence at or above which the default clock is metric (02 section 5.4). */
const METRIC_CONFIDENCE = 0.5;

/** The mutable-in-spirit fields of a state; `make` freezes the result. */
interface Fields {
  mode: ClockMode;
  playing: boolean;
  tick: Tick;
  anchor: { audioTime: number; tick: Tick };
  speed: number;
  loop: LoopRange | undefined;
  countIn: CountInBars;
  group: number;
  timing: TransportTiming;
}

function make(f: Fields): TransportState {
  const state: TransportState = {
    mode: f.mode,
    playing: f.playing,
    tick: f.tick,
    anchor: Object.freeze({ audioTime: f.anchor.audioTime, tick: f.anchor.tick }),
    speed: f.speed,
    ...(f.loop === undefined ? {} : { loop: Object.freeze({ a: f.loop.a, b: f.loop.b }) }),
    countIn: f.countIn,
    group: f.group,
    timing: f.timing,
  };
  return Object.freeze(state);
}

/** A copy of `s` with `patch` applied. */
function next(s: TransportState, patch: Partial<Fields> = {}): TransportState {
  return make({
    mode: s.mode,
    playing: s.playing,
    tick: s.tick,
    anchor: s.anchor,
    speed: s.speed,
    loop: s.loop,
    countIn: s.countIn,
    group: s.group,
    timing: s.timing,
    ...patch,
  });
}

function clampSpeed(speed: number, fallback: number): number {
  if (Number.isNaN(speed)) return fallback;
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
}

function clampCountIn(n: number, fallback: CountInBars): CountInBars {
  if (Number.isNaN(n)) return fallback;
  return Math.min(2, Math.max(0, Math.round(n))) as CountInBars;
}

/** Number of values in the sorted sequence that are at most (or, strictly, below) `tick`. */
function countUpTo(n: number, at: (i: number) => number, tick: number, strictly: boolean): number {
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const v = at(mid);
    if (strictly ? v < tick : v <= tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const arrayAt =
  (xs: readonly number[]) =>
  (i: number): number =>
    xs[i] as number;

/** Index of the group playing at `tick`: the last group at or before it; 0 before the first. */
function groupAt(timing: TransportTiming, tick: Tick): number {
  const n = countUpTo(timing.groupTicks.length, arrayAt(timing.groupTicks), tick, false);
  return Math.max(0, n - 1);
}

/** Length of bar 0 in ticks (the unit of a count-in); 0 for a piece with no bars. */
function bar0Length(timing: TransportTiming): number {
  const first = timing.barStarts[0];
  if (first === undefined) return 0;
  return (timing.barStarts[1] ?? timing.endTick) - first;
}

/**
 * The index of the first group that starts strictly after `tick`, or `undefined` when there is none.
 * @public
 */
export function nextGroup(timeline: Pick<Timeline, "groups">, tick: Tick): number | undefined {
  const { groups } = timeline;
  const i = countUpTo(groups.length, (k) => (groups[k] as { tick: Tick }).tick, tick, false);
  return i < groups.length ? i : undefined;
}

/**
 * The index of the last group that starts strictly before `tick`, or `undefined` when there is none.
 * @public
 */
export function prevGroup(timeline: Pick<Timeline, "groups">, tick: Tick): number | undefined {
  const { groups } = timeline;
  const i = countUpTo(groups.length, (k) => (groups[k] as { tick: Tick }).tick, tick, true);
  return i > 0 ? i - 1 : undefined;
}

/** Ticks per counted beat for a time signature (see the module notes). */
function beatTicksOf(timeSig: readonly number[]): number {
  const beats = timeSig[0] ?? 4;
  const unit = timeSig[1] ?? 4;
  const compound = beats > 3 && beats % 3 === 0;
  if (unit === 8) return compound ? 3 * 480 : 480;
  if (unit === 16) return compound ? 3 * 240 : 240;
  return PPQ;
}

function freezeTiming(timeline: Timeline): TransportTiming {
  return Object.freeze({
    tempo: Object.freeze({
      points: Object.freeze(timeline.tempo.points.map((p) => Object.freeze({ tick: p.tick, bpm: p.bpm, seconds: p.seconds }))),
    }),
    barStarts: Object.freeze(timeline.bars.map((b) => b.startTick)),
    beatTicks: Object.freeze(timeline.bars.map((b) => beatTicksOf(b.timeSig))),
    groupTicks: Object.freeze(timeline.groups.map((g) => g.tick)),
    endTick: timeline.endTick,
  }) as TransportTiming;
}

/**
 * A paused transport at tick 0. The clock defaults to `metric` when the timeline's timing
 * confidence is at least 0.5 and to `step` otherwise; speed and count-in are clamped.
 * @public
 */
export function initialTransport(timeline: Timeline, options: TransportOptions = {}): TransportState {
  const timing = freezeTiming(timeline);
  const mode = options.mode ?? (timeline.confidence.timing >= METRIC_CONFIDENCE ? "metric" : "step");
  return make({
    mode,
    playing: false,
    tick: 0,
    anchor: { audioTime: mode === "step" ? NO_MOTION : 0, tick: 0 },
    speed: clampSpeed(options.speed ?? 1, 1),
    loop: undefined,
    countIn: clampCountIn(options.countIn ?? 0, 0),
    group: 0,
    timing,
  });
}

/**
 * The tick at an audio time, loop applied, before the end-of-piece clamp. Computed from the
 * anchor so no error accumulates over repeated loops.
 */
function rawTickAt(state: TransportState, audioTime: number): Tick {
  if (state.mode === "step" || !state.playing) return state.tick;
  const map = state.timing.tempo;
  const elapsed = Math.max(0, audioTime - state.anchor.audioTime) * state.speed;
  let seconds = ticksToSeconds(map, state.anchor.tick) + elapsed;
  const loop = state.loop;
  if (loop !== undefined && state.anchor.tick < loop.b) {
    const from = ticksToSeconds(map, loop.a);
    const length = ticksToSeconds(map, loop.b) - from;
    if (length > 0 && seconds >= from + length) {
      const laps = Math.floor((seconds - from) / length);
      seconds = from + (seconds - from - laps * length);
      const wrapped = secondsToTicks(map, seconds);
      // Rounding can land a hair outside [a, b); at the boundary the position is A.
      return wrapped < loop.a || wrapped >= loop.b ? loop.a : wrapped;
    }
  }
  return secondsToTicks(map, seconds);
}

/** Step-mode position: the anchor tick advanced at nominal tempo, held just before the next group. */
function stepTickAt(state: TransportState, audioTime: number): Tick {
  const { timing, anchor } = state;
  if (anchor.tick < 0) return state.tick;
  const following = countUpTo(timing.groupTicks.length, arrayAt(timing.groupTicks), anchor.tick, false);
  const limit = (timing.groupTicks[following] ?? timing.endTick) - 1;
  if (limit <= anchor.tick) return state.tick;
  const seconds = ticksToSeconds(timing.tempo, anchor.tick) + Math.max(0, audioTime - anchor.audioTime);
  return Math.min(secondsToTicks(timing.tempo, seconds), limit);
}

function tickAt(state: TransportState, audioTime: number): Tick {
  if (state.mode === "step") return stepTickAt(state, audioTime);
  return Math.min(rawTickAt(state, audioTime), state.timing.endTick);
}

/**
 * The position at an audio time: unrolled tick, 0-based bar, 1-based fractional beat, and
 * whether it is inside a count-in (negative tick, bar and beat). Pure; does not change the state.
 * @public
 */
export function positionAt(state: TransportState, audioTime: number): TransportPosition {
  const tick = tickAt(state, Number.isFinite(audioTime) ? audioTime : state.anchor.audioTime);
  const { barStarts } = state.timing;
  if (tick < 0) {
    const length = bar0Length(state.timing);
    return {
      tick,
      bar: length > 0 ? Math.floor(tick / length) : -1,
      beat: tick / (state.timing.beatTicks[0] ?? PPQ),
      inCountIn: true,
    };
  }
  const bar = Math.max(0, countUpTo(barStarts.length, arrayAt(barStarts), tick, false) - 1);
  const beatTicks = state.timing.beatTicks[bar] ?? PPQ;
  return { tick, bar, beat: 1 + (tick - (barStarts[bar] ?? 0)) / beatTicks, inCountIn: false };
}

/** Sorted bar starts, group ticks and the end: the points a loop may use. */
function boundaries(timing: TransportTiming): number[] {
  return [...new Set([0, ...timing.barStarts, ...timing.groupTicks, timing.endTick])].sort((x, y) => x - y);
}

function snapLoop(timing: TransportTiming, loop: LoopRange | null): LoopRange | undefined {
  if (loop === null || !Number.isFinite(loop.a) || !Number.isFinite(loop.b)) return undefined;
  const points = boundaries(timing);
  const a = Math.min(Math.max(loop.a, 0), timing.endTick);
  const b = Math.min(Math.max(loop.b, 0), timing.endTick);
  const at = arrayAt(points);
  const below = countUpTo(points.length, at, a, false); // points <= a
  const snappedA = points[Math.max(0, below - 1)] as number;
  const strictlyBelow = countUpTo(points.length, at, b, true); // points < b
  const snappedB = points[strictlyBelow] ?? timing.endTick; // smallest point at or after b
  return snappedA < snappedB ? { a: snappedA, b: snappedB } : undefined;
}

function seekTick(timing: TransportTiming, target: SeekTarget): Tick | undefined {
  const pick = (xs: readonly number[], i: number): Tick | undefined =>
    Number.isNaN(i) ? undefined : (xs[Math.min(xs.length - 1, Math.max(0, Math.floor(i)))] ?? 0);
  switch (target.kind) {
    case "tick":
      return Number.isNaN(target.tick) ? undefined : Math.min(timing.endTick, Math.max(0, target.tick));
    case "bar":
      return pick(timing.barStarts, target.bar);
    case "group":
      return pick(timing.groupTicks, target.group);
  }
}

/**
 * Re-anchors at the current position when the clock is running, so a change to speed, loop or
 * position never moves it; otherwise applies only `patch`.
 */
function reanchor(state: TransportState, audioTime: number, patch: Partial<Fields>): TransportState {
  if (state.mode !== "metric" || !state.playing) return next(state, patch);
  const tick = tickAt(state, audioTime);
  return next(state, { tick, anchor: { audioTime, tick }, group: groupAt(state.timing, tick), ...patch });
}

/** Moves to `tick` and re-anchors there, keeping `playing`. */
function moveTo(state: TransportState, audioTime: number, tick: Tick): TransportState {
  return next(state, { tick, anchor: { audioTime, tick }, group: groupAt(state.timing, Math.max(0, tick)) });
}

function play(state: TransportState, audioTime: number): TransportState {
  if (state.mode === "step" || state.playing) return next(state);
  const { timing } = state;
  let tick = state.tick;
  if (state.loop !== undefined && tick >= state.loop.b) tick = state.loop.a; // at or past B: start from A
  else if (tick >= timing.endTick) tick = 0; // at the end: start over
  if (tick === 0 && state.countIn > 0) tick = -state.countIn * bar0Length(timing);
  return next(state, {
    playing: true,
    tick,
    anchor: { audioTime, tick },
    group: groupAt(timing, Math.max(0, tick)),
  });
}

function pause(state: TransportState, audioTime: number): TransportState {
  if (!state.playing) return next(state);
  const tick = tickAt(state, audioTime);
  return next(state, {
    playing: false,
    tick,
    anchor: { audioTime, tick },
    group: groupAt(state.timing, Math.max(0, tick)),
  });
}

function step(state: TransportState, direction: "forward" | "back", audioTime: number): TransportState {
  const here = state.mode === "step" ? state.tick : tickAt(state, audioTime);
  const ticks = state.timing.groupTicks;
  // First group after `here` going forward; last group before it going back; none means clamp.
  const index =
    direction === "forward"
      ? countUpTo(ticks.length, arrayAt(ticks), here, false)
      : countUpTo(ticks.length, arrayAt(ticks), here, true) - 1;
  const tick = ticks[index] ?? here;
  return moveTo(state, audioTime, tick);
}

function setMode(state: TransportState, mode: ClockMode, audioTime: number): TransportState {
  if (mode === state.mode) return next(state);
  const here = state.mode === "step" ? state.tick : tickAt(state, audioTime);
  const tick = mode === "step" ? Math.max(0, here) : here;
  return next(state, {
    mode,
    playing: false,
    tick,
    anchor: { audioTime: mode === "step" ? NO_MOTION : audioTime, tick },
    group: groupAt(state.timing, Math.max(0, tick)),
  });
}

/**
 * The transport reducer: a new state for an action, never mutating the state or the action.
 * Every action carries the audio time at which it happens. See the module notes for the rules.
 * @public
 */
export function transport(state: TransportState, action: TransportAction): TransportState {
  const at = action.audioTime;
  if (!Number.isFinite(at)) return state;
  switch (action.type) {
    case "play":
      return play(state, at);
    case "pause":
      return pause(state, at);
    case "seek": {
      const tick = seekTick(state.timing, action.target);
      return tick === undefined ? next(state) : moveTo(state, at, tick);
    }
    case "step":
      return step(state, action.direction, at);
    case "setSpeed":
      return reanchor(state, at, { speed: clampSpeed(action.speed, state.speed) });
    case "setLoop":
      return reanchor(state, at, { loop: snapLoop(state.timing, action.loop) });
    case "setMode":
      return setMode(state, action.mode, at);
    case "setCountIn":
      return next(state, { countIn: clampCountIn(action.countIn, state.countIn) });
    case "tick": {
      if (state.mode !== "metric" || !state.playing) return next(state);
      const raw = rawTickAt(state, at);
      if (raw >= state.timing.endTick) {
        const end = state.timing.endTick;
        return next(state, { playing: false, tick: end, anchor: { audioTime: at, tick: end }, group: groupAt(state.timing, end) });
      }
      return next(state, { group: groupAt(state.timing, Math.max(0, raw)) });
    }
  }
}
