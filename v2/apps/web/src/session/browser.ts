/** The session's dependencies in a browser page, and the page events it listens to. */

import demoText from "../assets/amazing-grace.atex?raw";
import risingSun from "../assets/house-of-the-rising-sun.cho?raw";
import { currentLook, keepLook, readLook, setLook } from "../design/theme";
import { createBand, loadKeys, openMicrophone, type KeysSample } from "../audio";
import { browserRuntimeDeps } from "../transport";
import type { AudioHost, SessionDeps } from "./deps";
import { getAudio } from "./host/audioEngine";
import { createBrowserPdfHost } from "../import/pdf";
import { createImportHost, type WorkerLike } from "./host/importHost";
import { openIndexedDb } from "./storage/indexedDb";
import { focusOf } from "./focus";
import { createIds } from "./ids";
import type { Session } from "./types";
import { clickSound, clickSoundFrom } from "./clickSound";
import { guitarFinish, guitarFinishFrom } from "./guitarFinish";
import { installAsked } from "./installAsked";
import type { KeptNote } from "./kept";
import { balance } from "./balance";
import { noSoundTold, silentSongs } from "./noSound";
import { progressSeen } from "./progressSeen";
import { volume } from "./volume";

/** What the app frame knows and the session does not: the addresses. */
export type AddressDeps = Pick<SessionDeps, "linkTo" | "navigate">;

export function browserDeps(address: AddressDeps): SessionDeps {
  let audio: AudioHost | undefined;
  let context: AudioContext | undefined;
  const heard = new Set<() => void>();
  let piano: Promise<readonly KeysSample[]> | undefined;
  return {
    ...address,
    soundWatch: {
      // No context yet means nothing has tried to sound.
      running: () => context === undefined || context.state === "running" || context.state === "closed",
      subscribe(listener) {
        heard.add(listener);
        return () => void heard.delete(listener);
      },
    },
    clock: {
      epochMs: () => Date.now(),
      utcOffsetMinutes: () => -new Date().getTimezoneOffset(),
      perfNow: () => performance.now(),
    },
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as number | undefined),
    // Reading `indexedDB` can throw by itself; here that is a rejection.
    openStorage: async () => {
      const storage = await openIndexedDb(indexedDB, Date.now);
      // Asks the browser not to drop the songs when the disk is short of room. Not waited for: it may ask the player. Only a secure address has it.
      void navigator.storage?.persist?.().catch(() => undefined);
      return storage;
    },
    unsaved,
    place,
    subject,
    tabs: createTabs(),
    demo: { fileName: "amazing-grace.atex", text: demoText },
    demoSheets: [{ fileName: "house-of-the-rising-sun.cho", text: risingSun }],
    audio() {
      if (audio === undefined) {
        const { ctx, sink } = getAudio();
        if (context === undefined) {
          context = ctx;
          ctx.addEventListener("statechange", () => heard.forEach((l) => l()));
          heard.forEach((l) => l());
        }
        audio = { runtime: browserRuntimeDeps(ctx, sink), resume: () => (ctx.state === "running" ? undefined : ctx.resume()) };
      }
      return audio;
    },
    async band() {
      const { ctx, sink, sounds } = getAudio();
      // One that failed is asked for again with the next press.
      piano ??= loadKeys(ctx).catch((error: unknown) => {
        piano = undefined;
        throw error;
      });
      const [set, keys] = await Promise.all([sounds, piano]);
      return (options) => createBand(ctx, set, keys, sink.output, options);
    },
    async microphone() {
      const { ctx } = getAudio();
      if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
      return openMicrophone(ctx);
    },
    readerHosts: () => ({
      score: createImportHost({
        createWorker: () => new Worker(new URL("./host/worker/importWorker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike,
      }),
      pdf: createBrowserPdfHost(),
    }),
    keepAwake: createWakeLock(),
    copyText: async (text) => navigator.clipboard.writeText(text),
    choices: {
      look: { get: () => JSON.stringify(currentLook()), set: (text) => setLook(readLook(text)) },
      "click-sound": { get: clickSound.get, set: (text) => clickSound.set(clickSoundFrom(text)) },
      "guitar-finish": { get: guitarFinish.get, set: (text) => guitarFinish.set(guitarFinishFrom(text)) },
    },
    saveFile: download,
    openFile(name, mime, data) {
      // The address stays good for as long as this page is open: the tab reads it again when it is loaded anew, printed or saved.
      if (window.open(URL.createObjectURL(new Blob([data], { type: mime }))) === null) download(name, mime, data);
    },
    newId: createIds(Date.now, () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0),
  };
}

function download(name: string, mime: string, data: string | Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The download has read the address by then.
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const UNSAVED_KEY = "guitar-tutor-unsaved";

const unsaved: SessionDeps["unsaved"] = {
  get() {
    try {
      return localStorage.getItem(UNSAVED_KEY);
    } catch {
      return null;
    }
  },
  set(text) {
    try {
      if (text === null) localStorage.removeItem(UNSAVED_KEY);
      else localStorage.setItem(UNSAVED_KEY, text);
    } catch {
      // Blocked or full: the database's own write is all there is.
    }
  },
};

const PLACE_KEY = "guitar-tutor-place";

const place: NonNullable<SessionDeps["place"]> = {
  get() {
    try {
      return localStorage.getItem(PLACE_KEY);
    } catch {
      return null;
    }
  },
  set(text) {
    try {
      if (text === null) localStorage.removeItem(PLACE_KEY);
      else localStorage.setItem(PLACE_KEY, text);
    } catch {
      // Blocked or full: the next visit shows the Library, as it would for a first one.
    }
  },
};

/** What each screen keeps of its own subject, beside the place (UX-03a): one entry a screen, named for it. */
const subject: NonNullable<SessionDeps["subject"]> = {
  get(name) {
    try {
      return localStorage.getItem(`guitar-tutor-subject-${name}`);
    } catch {
      return null;
    }
  },
  set(name, text) {
    try {
      if (text === null) localStorage.removeItem(`guitar-tutor-subject-${name}`);
      else localStorage.setItem(`guitar-tutor-subject-${name}`, text);
    } catch {
      // Blocked or full: the next visit starts from the first key, as a first one does.
    }
  },
};

/** Word between the tabs that have the app open. A tab that was asleep may have missed it, so coming back in sight counts as word too. */
function createTabs(): NonNullable<SessionDeps["tabs"]> {
  const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("guitar-tutor");
  return {
    tell: () => channel?.postMessage("saved"),
    listen(heard) {
      const onVisible = (): void => {
        if (document.visibilityState === "visible") heard();
      };
      channel?.addEventListener("message", heard);
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        channel?.removeEventListener("message", heard);
        document.removeEventListener("visibilitychange", onVisible);
      };
    },
  };
}

/** A small choice of this device, under a name of its own (kept.ts). */
const keptAs = (key: string): KeptNote => ({
  get() {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(text) {
    try {
      localStorage.setItem(key, text);
    } catch {
      // Blocked or full: it lasts as long as the page does.
    }
  },
});

volume.keepIn(keptAs("guitar-tutor-volume"));
balance.keepIn(keptAs("guitar-tutor-balance"));
noSoundTold.keepIn(keptAs("guitar-tutor-no-sound"));
silentSongs.keepIn(keptAs("guitar-tutor-silent-songs"));
progressSeen.keepIn(keptAs("guitar-tutor-progress-seen"));
clickSound.keepIn(keptAs("guitar-tutor-click-sound"));
guitarFinish.keepIn(keptAs("guitar-tutor-guitar-finish"));
installAsked.keepIn(keptAs("guitar-tutor-install-asked"));
keepLook(keptAs("guitar-tutor-look"), location.search);

/** Keeps the screen on while asked to. The browser drops the lock when the page is hidden, so it is taken again after that. */
function createWakeLock(): (on: boolean) => void {
  let wanted = false;
  let lock: WakeLockSentinel | undefined;
  const take = async (): Promise<void> => {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible" || (lock !== undefined && !lock.released)) return;
    try {
      const taken = await navigator.wakeLock.request("screen");
      if (wanted && (lock === undefined || lock.released)) lock = taken;
      else await taken.release();
    } catch {
      // Refused, for example on a low battery: the screen may go dark.
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (wanted) void take();
  });
  return (on) => {
    wanted = on;
    if (on) void take();
    else {
      void lock?.release().catch(() => undefined);
      lock = undefined;
    }
  };
}

/** Tells the session about the window's size, key presses and the page going away. Returns the function that stops it. */
export function connectPage(session: Session): () => void {
  /** The reader's own text size: the root's font size, which the UI scale no longer touches (DX-01). */
  const textSize = (): number => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
  /** A touch screen: a coarse pointer and nothing to hover with (a phone or a tablet, not a laptop or a desktop, whatever its zoom). */
  const touchScreen = (): boolean => window.matchMedia("(pointer: coarse) and (hover: none)").matches;
  const onResize = (): void => session.setWindowSize(window.innerWidth, window.innerHeight, textSize(), touchScreen());
  // A button that was pressed with a pointer has the focus only because of that: Space is then the player's, not another press of it. Who goes
  // from control to control with Tab has Space press them.
  let pointed = false;
  const onPointer = (): void => void (pointed = true);
  const onTab = (event: KeyboardEvent): void => {
    if (event.key === "Tab") pointed = false;
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    const { key, repeat, ctrlKey, altKey, metaKey } = event;
    const at = focusOf(event.target);
    if (session.shell.commands.pressKey({ key, repeat, modified: ctrlKey || altKey || metaKey, focus: at === "control" && pointed ? "none" : at })) event.preventDefault();
  };
  const save = (): void => void session.flush();
  const onHide = (): void => {
    if (document.visibilityState === "hidden") save();
  };
  onResize();
  window.addEventListener("resize", onResize);
  // The text size changes without a resize: a box 1 rem wide grows with it.
  const probe = document.createElement("span");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:absolute;top:0;left:0;width:1rem;height:0;visibility:hidden;pointer-events:none";
  document.body.append(probe);
  const text = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(onResize);
  text?.observe(probe);
  window.addEventListener("pointerdown", onPointer, true);
  window.addEventListener("keydown", onTab, true);
  window.addEventListener("keydown", onKey);
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", onHide);
  return () => {
    window.removeEventListener("resize", onResize);
    text?.disconnect();
    probe.remove();
    window.removeEventListener("pointerdown", onPointer, true);
    window.removeEventListener("keydown", onTab, true);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("pagehide", save);
    document.removeEventListener("visibilitychange", onHide);
    save();
  };
}
