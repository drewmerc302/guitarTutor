/**
 * React binding for the transport runtime (WP-44 builds the page).
 */

import type { Runtime, RuntimeSnapshot } from "./runtime";

/** The runtime's latest snapshot, re-rendering on every publish. */
export function useRuntimeSnapshot(runtime: Pick<Runtime, "getSnapshot" | "subscribe">): RuntimeSnapshot {
  void runtime;
  throw new Error("not implemented: useRuntimeSnapshot");
}
