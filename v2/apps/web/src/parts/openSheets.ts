import { useSyncExternalStore } from "react";

/** The open sheets, the one on top last. */
let sheets: readonly HTMLElement[] = [];
const listeners = new Set<() => void>();

function set(next: readonly HTMLElement[]): void {
  sheets = next;
  listeners.forEach((l) => l());
}

/** Call when a sheet has opened; returns what to call when it closes. */
export function sheetOpened(sheet: HTMLElement): () => void {
  set([...sheets, sheet]);
  return () => set(sheets.filter((s) => s !== sheet));
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The sheet on top, or null. While there is one, everything outside it is inert: not seen by a screen reader either. */
export const useTopSheet = (): HTMLElement | null => useSyncExternalStore(subscribe, () => sheets[sheets.length - 1] ?? null, () => null);
