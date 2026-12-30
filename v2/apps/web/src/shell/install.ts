/** Whether the site can be made an app of this device, and how. */

import { useSyncExternalStore } from "react";

/** What Chrome and Edge hand a page that can be installed; Safari has nothing like it. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/**
 * `steps`: an iPhone or an iPad, where only the player can do it, from the Share menu. `ask`: the browser asks once the page tells it to.
 * `null`: it is open as an app now, or this browser has no way that a page can know of.
 */
export type InstallWay = "steps" | "ask" | null;

let prompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const tell = (next: InstallPrompt | null): void => {
  prompt = next;
  for (const listener of [...listeners]) listener();
};

// The browser says so once, soon after the page loads: it is heard before anything is drawn.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    tell(e as InstallPrompt);
  });
  window.addEventListener("appinstalled", () => tell(null));
}

/** Only iOS and iPadOS have `navigator.standalone`: true in an app from the Home Screen, false in a browser. */
export function installWay(standalone: unknown, asApp: boolean, canAsk: boolean): InstallWay {
  if (standalone === true || asApp) return null;
  if (standalone === false) return "steps";
  return canAsk ? "ask" : null;
}

const wayNow = (): InstallWay => installWay((navigator as { standalone?: unknown }).standalone, window.matchMedia("(display-mode: standalone)").matches, prompt !== null);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useInstallWay = (): InstallWay => useSyncExternalStore(subscribe, wayNow, () => null);

const touched = (): boolean => window.matchMedia("(pointer: coarse)").matches;

/** The way to install, on a phone or a tablet only: a computer has the room as it is. */
export const useBestAsApp = (): InstallWay => useSyncExternalStore(subscribe, () => (touched() ? wayNow() : null), () => null);

/** Has the browser ask the player. It can be told to once; it says so again when it can be told again. */
export function askToInstall(): void {
  const asked = prompt;
  tell(null);
  void asked?.prompt().catch(() => undefined);
}
