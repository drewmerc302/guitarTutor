/**
 * The tour of the song player: five things to try, one after another, on the demo song. It holds only which step is
 * shown. It starts with the demo open at its first bar and ends when the player is left.
 */

import { useSyncExternalStore } from "react";

export const TOUR_STEPS = 5;

let step: number | null = null;
const listeners = new Set<() => void>();
const get = (): number | null => step;
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const tour = {
  get,
  /** Shows a step, counted from 0; one past the last ends the tour, as `null` does. */
  show(next: number | null): void {
    step = next === null || next < 0 || next >= TOUR_STEPS ? null : next;
    for (const listener of [...listeners]) listener();
  },
};

export const useTour = (): number | null => useSyncExternalStore(subscribe, get, get);

