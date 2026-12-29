/**
 * One small choice of this device (its headphones, its ears), not of the profile: a note that browser.ts keeps. It is a
 * store of its own, outside the session\u0027s state, so that changing it draws again only what shows it.
 */

import { useSyncExternalStore } from "react";

/** Where it is kept: a text, or nothing yet. Neither call throws. */
export interface KeptNote {
  get(): string | null;
  set(text: string): void;
}

export interface Kept<T> {
  get(): T;
  /** Changes it, and keeps it. */
  set(next: T): void;
  /** Reads the kept value, and keeps every later one there. Called as the page\u0027s scripts load, before anything can sound. */
  keepIn(note: KeptNote): void;
  subscribe(listener: () => void): () => void;
  use(): T;
}

/** `read` makes a value of a kept text, whatever that is. */
export function createKept<T extends string | number>(read: (text: string | null) => T): Kept<T> {
  let note: KeptNote | undefined;
  let value = read(null);
  const listeners = new Set<() => void>();
  const get = (): T => value;
  const take = (next: T): void => {
    value = next;
    for (const listener of [...listeners]) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    get,
    set(next) {
      note?.set(String(next));
      take(next);
    },
    keepIn(kept) {
      note = kept;
      take(read(kept.get()));
    },
    subscribe,
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}
