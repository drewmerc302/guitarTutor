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
