/**
 * React binding for the transport runtime (WP-44 builds the page).
 */

import { useSyncExternalStore } from "react";
import type { Runtime, RuntimeSnapshot } from "./runtime";

/**
 * The runtime's latest snapshot, re-rendering on every publish. Built on
 * `useSyncExternalStore`: the snapshot object only changes when the runtime
 * publishes, so a component re-renders once per published frame.
 */
export function useRuntimeSnapshot(runtime: Pick<Runtime, "getSnapshot" | "subscribe">): RuntimeSnapshot {
  return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}

/**
 * A slice of the runtime's snapshot, re-rendering only when the slice changes.
 */
export function useRuntimeSelector<T>(
  _runtime: Pick<Runtime, "getSnapshot" | "subscribe">,
  _selector: (snapshot: RuntimeSnapshot) => T,
  _isEqual?: (a: T, b: T) => boolean,
): T {
  void [_runtime, _selector, _isEqual];
  throw new Error("not implemented: useRuntimeSelector");
}
