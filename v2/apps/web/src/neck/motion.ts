import { useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";
const subscribe = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** The `prefers-reduced-motion` setting, or `override` when one is given. */
export function useReducedMotion(override?: boolean): boolean {
  const prefers = useSyncExternalStore(subscribe, () => window.matchMedia(REDUCED).matches, () => false);
  return override ?? prefers;
}
