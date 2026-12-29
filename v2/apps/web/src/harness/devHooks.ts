/**
 * Test hooks, installed only in dev builds (`import.meta.env.DEV`): a way for
 * the e2e specs to inject a worker factory (a worker that hangs or dies), reach
 * the current runtime, read the context time and the calibration clicks the
 * runtime scheduled, and tap the calibration at known offsets from those
 * clicks. Nothing here exists in a production build.
 */

import type { AudioEvent } from "@gt/contracts";
import type { Runtime, SchedulerSink } from "../transport";
import { getAudio } from "../session/host/audioEngine";
import type { WorkerLike } from "../session/host/importHost";

/** What the harness registers for the hook to use. */
interface DevState {
  runtime: Runtime | undefined;
  /** The calibration panel's tap, while calibrating. */
  calibration: { tap(contextTime: number): void } | undefined;
  /** Context times of the calibration clicks the runtime gave its sink, in the order scheduled. */
  clicks: number[];
  /** True while a calibration runs: only then are clicks noted. */
  recording: boolean;
}

export const devState: DevState = { runtime: undefined, calibration: undefined, clicks: [], recording: false };

/** `window.__gtHarness`. */
export interface DevHook {
  workerFactory?: () => WorkerLike;
  runtime(): Runtime | undefined;
  /** The audio context's current time, seconds. */
  contextTime(): number;
  /** The context times of the calibration clicks scheduled so far (what the runtime's own sink was given). */
  clickTimes(): number[];
  /** Taps once per calibration click k, at that click's time plus `offsetsMs[k]`, through the Tap button's own code path. */
  tapOffsets(offsetsMs: number[]): void;
}

const hook: DevHook = {
  runtime: () => devState.runtime,
  contextTime: () => getAudio().ctx.currentTime,
  clickTimes: () => [...devState.clicks],
  tapOffsets(offsetsMs) {
    const c = devState.calibration;
    if (c === undefined) return;
    offsetsMs.forEach((ms, k) => {
      const click = devState.clicks[k];
      if (click !== undefined) c.tap(click + ms / 1000);
    });
  },
};

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __gtHarness: DevHook }).__gtHarness = hook;
}

/** The injected worker factory, if a dev build was given one. */
export function injectedWorkerFactory(): (() => WorkerLike) | undefined {
  return import.meta.env.DEV ? hook.workerFactory : undefined;
}

/** The sink the runtime is built on: in a dev build one that notes the calibration clicks it is given. */
export function observedSink(sink: SchedulerSink): SchedulerSink {
  if (!import.meta.env.DEV) return sink;
  return {
    schedule(events: readonly AudioEvent[], origin, options) {
      if (devState.recording) for (const e of events) if (e.voice === "click") devState.clicks.push(origin + e.time);
      sink.schedule(events, origin, options);
    },
    stopAll: (atCtxTime) => sink.stopAll(atCtxTime),
    cancelAfter: (ctxTime) => sink.cancelAfter(ctxTime),
    setMix: (mix) => sink.setMix(mix),
  };
}
