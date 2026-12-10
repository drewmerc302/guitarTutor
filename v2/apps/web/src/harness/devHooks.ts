/**
 * Test hooks, installed only in dev builds (`import.meta.env.DEV`): a way for
 * the e2e specs to inject a worker factory (a worker that hangs or dies), reach
 * the current runtime, and tap the calibration at known offsets. Nothing here
 * exists in a production build.
 */

import type { Runtime } from "../transport";
import type { WorkerLike } from "./importHost";

/** What the harness registers for the hook to use. */
interface DevState {
  runtime: Runtime | undefined;
  calibration: { origin: number; beatSeconds: number; tap(contextTime: number): void } | undefined;
}

export const devState: DevState = { runtime: undefined, calibration: undefined };

/** `window.__gtHarness`. */
export interface DevHook {
  workerFactory?: () => WorkerLike;
  runtime(): Runtime | undefined;
  tapOffsets(offsetsMs: number[]): void;
}

const hook: DevHook = {
  runtime: () => devState.runtime,
  tapOffsets(offsetsMs) {
    const c = devState.calibration;
    if (c === undefined) return;
    offsetsMs.forEach((ms, k) => c.tap(c.origin + k * c.beatSeconds + ms / 1000));
  },
};

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __gtHarness: DevHook }).__gtHarness = hook;
}

/** The injected worker factory, if a dev build was given one. */
export function injectedWorkerFactory(): (() => WorkerLike) | undefined {
  return import.meta.env.DEV ? hook.workerFactory : undefined;
}
