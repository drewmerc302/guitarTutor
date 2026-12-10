/**
 * React bindings for the transport runtime (WP-44 builds the page).
 */

import { useRef, useSyncExternalStore } from "react";
import type { Runtime, RuntimeSnapshot } from "./runtime";

/**
 * The runtime's latest snapshot, re-rendering on every publish. Built on
 * `useSyncExternalStore`: the snapshot object only changes when the runtime
 * publishes, so a component re-renders once per published frame. A panel that
 * needs only part of the snapshot should use {@link useRuntimeSelector}.
 */
export function useRuntimeSnapshot(runtime: Pick<Runtime, "getSnapshot" | "subscribe">): RuntimeSnapshot {
  return useSyncExternalStore(runtime.subscribe, runtime.getSnapshot, runtime.getSnapshot);
}

/**
 * A slice of the runtime's snapshot, re-rendering only when the slice changes.
 *
 * `selector` picks the slice from a snapshot (it may be an inline function);
 * `isEqual` (default `Object.is`) says whether a new slice is the same as the
 * last one, and while it is, the previous slice object is returned, so a
 * panel that reads `s.settings` or `s.position.bar` is not rendered for the
 * fps and audio-time changes of every frame. Use a custom `isEqual` for a
 * selector that builds a new object each time.
 */
export function useRuntimeSelector<T>(
  runtime: Pick<Runtime, "getSnapshot" | "subscribe">,
  selector: (snapshot: RuntimeSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const last = useRef<{ snapshot: RuntimeSnapshot; selector: (s: RuntimeSnapshot) => T; value: T } | undefined>(undefined);
  const select = (): T => {
    const snapshot = runtime.getSnapshot();
    const prev = last.current;
    // Same snapshot and selector as last time: the same slice (getSnapshot must be stable between publishes).
    if (prev !== undefined && prev.snapshot === snapshot && prev.selector === selector) return prev.value;
    const next = selector(snapshot);
    const value = prev !== undefined && isEqual(prev.value, next) ? prev.value : next;
    last.current = { snapshot, selector, value };
    return value;
  };
  return useSyncExternalStore(runtime.subscribe, select, select);
}
