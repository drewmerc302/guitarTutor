/**
 * Clocks and transport (02 section 5.4, 03 section 5.2). The transport is a
 * pure reducer: `transport(state, action)` returns a new state and never
 * mutates its input.
 */

import type { Seconds, Tick } from "./score";
import type { TempoMap } from "./timeline";

/**
 * Which clock drives position: `metric` follows the audio clock through the
 * tempo map; `step` advances one event group per user action.
 * @public
 */
export type ClockMode = "metric" | "step";

/**
 * Count-in length in bars.
 * @public
 */
export type CountInBars = 0 | 1 | 2;

/**
 * A loop from tick `a` (inclusive) to tick `b` (exclusive) on the unrolled
 * timeline. Points lie on bar or group boundaries.
 * @public
 */
export interface LoopRange {
  a: Tick;
  b: Tick;
}

/**
 * The timing facts the reducer needs from the timeline, captured by
 * `initialTransport` so that `transport(state, action)` stays a two-argument
 * pure function.
 * @public
 */
export interface TransportTiming {
  tempo: TempoMap;
  /** Start tick of each unrolled bar. */
  barStarts: Tick[];
  /** Start tick of each event group. */
  groupTicks: Tick[];
  /**
   * Ticks per counted beat of each unrolled bar: a quarter (960) in simple
   * x/4 and x/2 meters, an eighth (480) in simple x/8, a dotted quarter (1440)
   * in compound 6/8, 9/8 and 12/8. Drives `TransportPosition.beat`.
   */
  beatTicks: number[];
  endTick: Tick;
}

/**
 * Transport state.
 * @public
 */
export interface TransportState {
  mode: ClockMode;
  playing: boolean;
  /** Position at the anchor (while paused, the position). */
  tick: Tick;
  /** Audio time and tick of the last re-anchoring; position while playing is derived from it. */
  anchor: { audioTime: Seconds; tick: Tick };
  /** Playback speed, 0.25 to 1. */
  speed: number;
  loop?: LoopRange;
  countIn: CountInBars;
  /** Index of the current event group. */
  group: number;
  timing: TransportTiming;
}

/**
 * Options for `initialTransport`.
 * @public
 */
export interface TransportOptions {
  /** Default: `metric` when timing confidence is at least 0.5, else `step`. */
  mode?: ClockMode;
  countIn?: CountInBars;
  speed?: number;
}

/**
 * Where to seek. `bar` is an unrolled bar index, 0-based (the engine
 * convention, see the package doc); `group` is an index into the timeline's
 * event groups.
 * @public
 */
export type SeekTarget =
  | { kind: "tick"; tick: Tick }
  | { kind: "bar"; bar: number }
  | { kind: "group"; group: number };

/**
 * A transport action. Every action carries the audio time at which it
 * happens so the reducer can re-anchor without reading a clock.
 *
 * Decision (Gate C): `setMode` and `setCountIn` extend 02 section 5.4's list
 * so the clock mode and count-in can change without a fresh
 * `initialTransport`, which would discard tick, loop and speed. Both keep the
 * current position, loop and speed.
 * @public
 */
export type TransportAction =
  | { type: "play"; audioTime: Seconds }
  | { type: "pause"; audioTime: Seconds }
  | { type: "seek"; target: SeekTarget; audioTime: Seconds }
  | { type: "step"; direction: "forward" | "back"; audioTime: Seconds }
  | { type: "setSpeed"; speed: number; audioTime: Seconds }
  | { type: "setLoop"; loop: LoopRange | null; audioTime: Seconds }
  | { type: "setMode"; mode: ClockMode; audioTime: Seconds }
  | { type: "setCountIn"; countIn: CountInBars; audioTime: Seconds }
  | { type: "tick"; audioTime: Seconds };

/**
 * Position derived from a state at an audio time (`positionAt`).
 * @public
 */
export interface TransportPosition {
  /** Unrolled tick; negative during a count-in. */
  tick: Tick;
  /** Unrolled bar index, 0-based; `-countIn` to -1 during a count-in. */
  bar: number;
  /**
   * 1-based fractional beat within the bar (1.0 is the downbeat). During a
   * count-in it is negative instead (TR-4): the tick divided by the ticks per
   * beat of bar 0, so a one-bar 4/4 count-in runs from -4 up toward 0 and a
   * two-bar one from -8.
   */
  beat: number;
  inCountIn: boolean;
}
