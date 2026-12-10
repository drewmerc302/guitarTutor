/**
 * Look-ahead scheduler (02 section 7, WP-42). Stub: the behaviour lands with
 * the implementation commit.
 */

import type { AudioEvent, AudioSources, FretEventId } from "@gt/contracts";
import type { ScheduleOptions } from "../audio";

/** Milliseconds between scheduler ticks (02 section 7: a 25 ms tick). */
export const SCHEDULER_TICK_MS = 25;
/** Seconds of playback planned ahead of the clock while the page is visible (100 to 150 ms). */
export const LOOKAHEAD_SECONDS = 0.125;
/** Seconds planned ahead while the page is hidden (browsers throttle background timers). */
export const HIDDEN_LOOKAHEAD_SECONDS = 2;
/** Seconds between an action that starts sound (play, seek, step) and the sound, so the first events are not late. */
export const START_LEAD_SECONDS = 0.05;

/** What the scheduler needs of the audio sink (a subset of `Sink`). */
export interface SchedulerSink {
  schedule(events: readonly AudioEvent[], origin: number, options?: ScheduleOptions): void;
  stopAll(atCtxTime?: number): void;
  cancelAfter(ctxTime: number): void;
}

/** Which sound a (re)start or stop cuts: nothing, voices that have not started, or everything. */
export type Cut = "none" | "unstarted" | "all";

/** Injected dependencies of {@link createScheduler}. */
export interface SchedulerDeps {
  /** Audio context time, seconds. */
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  /** True while the page is hidden. */
  isHidden(): boolean;
  sink: SchedulerSink;
  /** Called at the end of every scheduler tick while running. */
  onTick?: () => void;
}

/** One thing to schedule: sources on the playback clock and where that clock sits in context time. */
export interface SchedulePlan {
  sources: AudioSources;
  /** Context time at which playback-clock time 0 sounds. */
  origin: number;
  /** Playback-clock seconds to plan from (the position the plan starts at). */
  from: number;
  strumIndexOf?: (id: FretEventId) => number | undefined;
  /** Keeps only the events it returns true for. */
  filter?: (event: AudioEvent) => boolean;
  /** Sees every batch handed to the sink, with its origin. */
  observe?: (events: readonly AudioEvent[], origin: number) => void;
}

/** A running look-ahead scheduler. */
export interface Scheduler {
  /** Replans: cuts what `cut` says (default `unstarted`), then plans from `plan.from` or the clock, whichever is later. */
  start(plan: SchedulePlan, cut?: Cut): void;
  /** Stops the timer and cuts what `cut` says (default `unstarted`). */
  stop(cut?: Cut): void;
  readonly running: boolean;
  /** Context time up to which events have been handed to the sink. */
  scheduledUntil(): number;
  /** Seconds planned ahead right now (visible or hidden). */
  lookahead(): number;
  dispose(): void;
}

/** Creates a scheduler (see the module notes). */
export function createScheduler(deps: SchedulerDeps): Scheduler {
  void deps;
  throw new Error("not implemented: createScheduler");
}
