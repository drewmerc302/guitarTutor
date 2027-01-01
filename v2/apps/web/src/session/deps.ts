/**
 * Everything the session touches outside itself, so that it runs in a test
 * with a fake clock, memory storage and a recording sink. `browser.ts` builds
 * the real ones.
 */

import type { PdfHost } from "../import/pdfHost";
import type { RuntimeDeps } from "../transport";
import type { Band, BandParts, Microphone, NoMicrophone } from "../audio";
import type { ImportHost } from "./host/importHost";
import type { KeptNote } from "./kept";
import type { AppStorage } from "./storage/types";
import type { PracticePlace, Screen } from "./types";

/** The page's one audio context, as the session uses it. */
export interface AudioHost {
  /** Clock, sink, timers and frame requests for the transport runtime; the metronome and auditions use the same sink. */
  runtime: RuntimeDeps;
  /** Wakes the context inside a user gesture; `undefined` when it is awake already. */
  resume(): Promise<void> | undefined;
}

/** Whether the browser lets the page's sound through, as the audio context says. */
export interface SoundWatch {
  /** False while the context is suspended or interrupted; true when it runs, and while there is none yet. */
  running(): boolean;
  /** Calls `listener` after every change of that; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** The microphone while it is open. */
export type MicrophoneHost = Microphone;

/** Makes a band that plays into the app's own volume. */
export type MakeBand = (options: { readonly bpm: number; readonly parts: BandParts }) => Band;

/** What one reader needs: an import host and a PDF host that are its own. */
export interface ReaderHosts {
  score: ImportHost;
  /** Reads a PDF into alphaTex and a report of what it was unsure of; `title` is the file's name without its extension. Never rejects. */
  pdf: PdfHost;
}

export interface SessionDeps {
  /** The audio context's own state; without it the sound counts as running. */
  soundWatch?: SoundWatch;
  /** The calendar and the event clock. */
  clock: {
    /** `Date.now()`. */
    epochMs(): number;
    /** Minutes east of UTC. */
    utcOffsetMinutes(): number;
    /** `performance.now()`, the clock of `event.timeStamp`. */
    perfNow(): number;
  };
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Opens the storage; rejects when the browser does not allow it. */
  openStorage(): Promise<AppStorage>;
  /**
   * One text that is kept at once, without a promise: the profile as it was
   * when the page went away. The database may drop a write made then. Never
   * throws; where the browser allows none, nothing is kept.
   */
  unsaved: { get(): string | null; set(text: string | null): void };
  /**
   * One text that is kept on this device beside the profile, not in it: where the player was
   * (a library item and a bar), so that a new visit can go back there. The same shape and the
   * same promise as `unsaved`: never throws, and where the browser allows none, nothing is
   * kept. Left out, nothing is remembered.
   */
  place?: { get(): string | null; set(text: string | null): void };
  /**
   * What each screen keeps of its own subject on this device (UX-03a): Explore's view, Practice's
   * drill. One text a screen, by name; the same promise as `place`:
   * never throws, and where the browser allows none, nothing is kept. Left out, nothing is.
   */
  subject?: { get(name: string): string | null; set(name: string, text: string | null): void };
  /**
   * The choices of this device that are kept outside the session (the look, the sound of the click and of the guitar), by
   * name, for a saved copy to carry. Setting one changes it at once; a text that makes no sense gives the usual one.
   */
  choices?: Readonly<Record<string, KeptNote>>;
  /**
   * The demo piece that ships with the app (UX-05a): an alphaTex file, put into the Library on the first visit. Whether it
   * was deleted is kept on the device (`subject`, "demo"), so that a deleted one stays gone. Left out, there is no demo.
   */
  demo?: { fileName: string; text: string };
  /** The chord sheets that ship with it (`demoSheet.ts`), in the same way ("demo-sheet"). A sheet is known by its file name. */
  demoSheets?: readonly { fileName: string; text: string }[];
  /**
   * The other tabs that have the app open. `tell` says that something was saved; `listen` hears it from another tab, and
   * when this one comes back in sight. Each tab holds all of it in memory: without this the last one to save would undo
   * what the others did. Left out, there are none.
   */
  tabs?: { tell(): void; listen(heard: () => void): () => void };
  /** The audio engine, made on the first call and the same one ever after. */
  audio(): AudioHost;
  /**
   * Gets the band of the Jam page ready: what it gives makes one that plays at once. Its sounds are loaded the first time,
   * and it rejects when they cannot be had. Left out, there is none.
   */
  band?(): Promise<MakeBand>;
  /** Asks for the microphone and opens it, in answer to a press, or says why there is none; never rejects. Left out, there is none. */
  microphone?(): Promise<MicrophoneHost | NoMicrophone>;
  /** New hosts, independent of those handed out before. No worker is made until a file is read. */
  readerHosts(): ReaderHosts;
  /** Keeps the screen awake while `on`; does nothing where the browser cannot. */
  keepAwake(on: boolean): void;
  /** Puts text on the clipboard; rejects when it is not allowed to. */
  copyText(text: string): Promise<void>;
  /** Hands a file to the player as a download. */
  saveFile(name: string, mime: string, data: string | Uint8Array<ArrayBuffer>): void;
  /** Shows a file in a tab of its own, to read, print or keep from there; hands it over as a download where the browser opens no tab. Only in answer to a press. */
  openFile(name: string, mime: string, data: Uint8Array<ArrayBuffer>): void;
  /** The full address of a shared state of Practice. */
  linkTo(screen: "practice", code: string): string;
  /** Changes the address to a screen; the app frame answers with `enterScreen`. */
  navigate(screen: Screen, page?: PracticePlace): void;
  /** A new unique id. */
  newId(): string;
}
