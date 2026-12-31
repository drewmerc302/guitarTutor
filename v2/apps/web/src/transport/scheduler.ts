/**
 * Look-ahead scheduler (02 section 7, WP-42).
 *
 * Every {@link SCHEDULER_TICK_MS} it plans the next window of the playback
 * clock with `planWindow` and hands the events to the sink, up to
 * {@link LOOKAHEAD_SECONDS} ahead of the audio clock (2 s while the page is
 * hidden, because browsers throttle background timers to about one tick a
 * second).
 *
 * The playback clock is the one `@gt/audioplan` plans on: seconds from tick 0
 * at the plan's speed, counting on past a loop's B (pass k is the loop body
 * shifted by k loop lengths, which is exactly how `positionAt` folds the
 * position). A plan places that clock in context time with its `origin`: the
 * context time at which playback-clock time 0 would sound. Playback-clock
 * time `t` therefore sounds at `origin + t`.
 *
 * Windows are `[t0, t1)` and join end to start, so an event belongs to exactly
 * one window (AP-1) and none is dropped or doubled. A window never starts
 * earlier than {@link MAX_LATE_SECONDS} before the current position of the
 * clock: when a tick comes late (a busy thread, a throttled tab) the events
 * that fell inside the gap are skipped instead of being handed over long past,
 * which the sink would drop; an event at most that late is still handed over,
 * because the sink plays it.
 *
 * When the page becomes hidden the scheduler plans at once with the hidden
 * lookahead (through `onVisibilityChange`), because the next timer tick of a
 * hidden page can come a second later and the visible lookahead would have run
 * out by then.
 */

import { planWindow } from "@gt/audioplan";
import type { AudioEvent, AudioSources, EventStrum, FretEventId } from "@gt/contracts";
import { MAX_LATE_SECONDS, type Mix, type ScheduleOptions } from "../audio";

/** Milliseconds between scheduler ticks (02 section 7: a 25 ms tick). */
export const SCHEDULER_TICK_MS = 25;
/** Seconds of playback planned ahead of the clock while the page is visible (02 section 7: 100 to 150 ms). */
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
  setMix(mix: Mix): void;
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
  /** Subscribes to the page becoming visible or hidden; returns the unsubscribe function. */
  onVisibilityChange?(listener: () => void): () => void;
  sink: SchedulerSink;
  /** Called at the end of every scheduler tick while running. */
  onTick?: () => void;
}

/** One thing to schedule: sources on the playback clock and where that clock sits in context time. */
export interface SchedulePlan {
  sources: AudioSources;
  /** The clicks are those of the metronome, in the sound chosen for it (`ScheduleOptions.metronome`). */
  metronome?: boolean;
  /** Context time at which playback-clock time 0 sounds. */
  origin: number;
  /** Playback-clock seconds to plan from (the position the plan starts at). */
  from: number;
  /** Events before `from` that lead up to it (a count-in), in time order: those not past are handed over when the plan starts. */
  before?: readonly AudioEvent[];
  strumOf?: (id: FretEventId) => EventStrum | undefined;
  /** The levels of the band that plays: set as it starts, and its events go through them. */
  mix?: Mix;
  /** The events are those of a song with its other tracks (`ScheduleOptions.balance`). */
  balance?: boolean;
  /** Keeps only the events it returns true for. */
  filter?: (event: AudioEvent) => boolean;
  /** Sees every batch handed to the sink, with its origin. */
  observe?: (events: readonly AudioEvent[], origin: number) => void;
}

/** A running look-ahead scheduler. */
export interface Scheduler {
  /**
   * Replans: cuts what `cut` says (default `none`), then plans from `plan.from`
   * or {@link MAX_LATE_SECONDS} before the clock, whichever is later.
   */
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
  let plan: SchedulePlan | undefined;
  /** Playback-clock seconds handed to the sink so far (exclusive end of the last window). */
  let cursor = 0;
  let handle: unknown;
  let disposed = false;
  let unsubscribeVisibility: (() => void) | undefined;

  const lookahead = (): number => (deps.isHidden() ? HIDDEN_LOOKAHEAD_SECONDS : LOOKAHEAD_SECONDS);

  const cut = (how: Cut): void => {
    const now = deps.now();
    if (how === "unstarted") deps.sink.cancelAfter(now);
    else if (how === "all") deps.sink.stopAll(now);
  };

  const planNext = (): void => {
    const p = plan;
    if (p === undefined) return;
    const t = deps.now() - p.origin;
    const t0 = Math.max(cursor, t - MAX_LATE_SECONDS);
    const t1 = t + lookahead();
    if (!(t1 > t0)) return;
    const planned = planWindow(p.sources, t0, t1);
    const events = p.filter === undefined ? planned : planned.filter(p.filter);
    if (events.length > 0) {
      const strumOf = p.strumOf;
      deps.sink.schedule(events, p.origin, { ...(strumOf === undefined ? {} : { strumOf }), ...(p.mix === undefined ? {} : { mix: true }), ...(p.balance === true ? { balance: true } : {}), ...(p.metronome === true ? { metronome: true } : {}) });
      p.observe?.(events, p.origin);
    }
    cursor = t1;
  };

  const clear = (): void => {
    if (handle !== undefined) deps.clearInterval(handle);
    handle = undefined;
    plan = undefined;
    unsubscribeVisibility?.();
    unsubscribeVisibility = undefined;
  };

  /** The page changed visibility: when it is hidden the timer is about to throttle, so plan the hidden lookahead now. */
  const onVisibility = (): void => {
    if (deps.isHidden()) planNext();
  };

  return {
    start(next, how = "none") {
      if (disposed) return;
      cut(how);
      plan = next;
      cursor = next.from;
      if (next.mix !== undefined) deps.sink.setMix(next.mix);
      const now = deps.now();
      const ahead = next.before?.filter((e) => next.origin + e.time >= now) ?? [];
      if (ahead.length > 0) deps.sink.schedule(ahead, next.origin);
      unsubscribeVisibility ??= deps.onVisibilityChange?.(onVisibility);
      handle ??= deps.setInterval(() => {
        planNext();
        deps.onTick?.();
      }, SCHEDULER_TICK_MS);
      planNext();
    },
    stop(how = "unstarted") {
      if (disposed) return;
      clear();
      cut(how);
    },
    get running() {
      return handle !== undefined;
    },
    scheduledUntil() {
      return plan === undefined ? Number.NEGATIVE_INFINITY : plan.origin + cursor;
    },
    lookahead,
    dispose() {
      disposed = true;
      clear();
    },
  };
}
