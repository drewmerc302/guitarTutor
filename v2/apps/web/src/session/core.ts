/**
 * What every part of the session shares: the profile and its saving, the key,
 * the player's own instrument, the screen, and the message on screen.
 */

import type { Instrument, IsoDate, ItemStats, Profile, Settings } from "@gt/contracts";
import { makeInstrument } from "@gt/fretboard";
import { exportProfile, importProfile, migrate } from "@gt/persistence";
import { emptyItemStats, localDay } from "@gt/practice";
import type { SessionDeps } from "./deps";
import { DEFAULT_TEMPO, newProfile } from "./defaults";
import { createEmitter } from "./store";
import { noteMs, toastMs } from "./toast";
import { createFallbackStorage } from "./storage/fallback";
import { createSaver } from "./storage/saver";
import type { AppStorage } from "./storage/types";
import type { Outcome, Screen } from "./types";

/** Frets from the nut to the end of the neck, as the importer counts them. */
const NECK_FRETS = 24;
/** The pitches an open string can be tuned to. */
const LOWEST_STRING = 12;
const HIGHEST_STRING = 100;

export const OK: { ok: true } = { ok: true };
export const refuse = (reason: string, message: string): Extract<Outcome, { ok: false }> => ({ ok: false, reason, message });

/** The instrument with a tuning and capo, or `undefined` when there is no such instrument. */
export function instrumentOf(tuning: readonly number[], capo: number): Instrument | undefined {
  const r = makeInstrument(tuning, capo, NECK_FRETS - capo);
  return r.ok ? r.value : undefined;
}

/** As `instrumentOf`, for strings that somebody could put on a guitar. */
export function playableInstrument(tuning: readonly number[], capo: number): Instrument | undefined {
  return tuning.some((m) => m < LOWEST_STRING || m > HIGHEST_STRING) ? undefined : instrumentOf(tuning, capo);
}

export interface Core {
  readonly deps: SessionDeps;
  readonly storage: AppStorage;
  profile(): Profile;
  settings(): Settings;
  /** Changes the profile and saves it after a pause. */
  updateProfile(change: (profile: Profile) => Profile): void;
  updateSettings(patch: Partial<Settings>): void;
  /** The practice figures of a library item. */
  updateStats(id: string, change: (stats: ItemStats) => ItemStats): void;
  /** An item was played just now: it counts as played today, and is the first of `lately`. */
  played(id: string): void;
  /** The items played last on this device, the last one first: a date alone does not tell those of one day apart. */
  lately(): readonly string[];
  /** Where each piece was left, by its id, as the player notes it. */
  places(): Readonly<Record<string, string>>;
  /** Notes where a piece was left; `null` forgets it. */
  keepPlace(id: string, text: string | null): void;
  /** Takes `lately` and `places` from the texts another device kept them in; what only this one knows comes after. */
  takeNotes(lately: string | undefined, places: string | undefined): void;
  /** The text a screen keeps of its own subject on this device (UX-03a); `null` when there is none. Never throws. */
  kept(name: string): { read(): string | null; write(text: string | null): void };
  /** Whether the Settings sheet is open. */
  settingsOpen(): boolean;
  setSettingsOpen(open: boolean): void;
  /** The one practice tempo. */
  tempo(): number;
  setTempo(bpm: number): void;
  /** The instrument in use: the player's own, or the borrowed one. */
  instrument(): Instrument;
  /** Uses another instrument until the Library or Play opens or the player changes theirs. The settings stay as they are. */
  borrowInstrument(instrument: Instrument): void;
  /** What to say while a borrowed instrument differs from the player's own, else `null`. */
  borrowedNote(): string | null;
  screen(): Screen;
  /** Records the screen the app frame shows. */
  setScreen(screen: Screen): void;
  today(): IsoDate;
  toast(): { id: number; text: string; undo?: boolean; large?: boolean } | null;
  /** Shows a message; with `undo`, it is the small note that offers to undo what it says (UX-12b). */
  showToast(text: string, undo?: () => Promise<Outcome>): void;
  /** The same, large: what a pedal or a key did, read from where the player sits. */
  announce(text: string): void;
  dismissToast(): void;
  /** Stops the message's timer while it is hovered or has focus, and starts it again, in full, when it is let go. */
  holdToast(on: boolean): void;
  /** Runs the note's undo and takes the note away. */
  undoToast(): Promise<Outcome>;
  notice(): string | null;
  /** Reads the profile; changes made meanwhile are kept on top of it. */
  load(): Promise<void>;
  /** Another tab saved: its profile is taken, with the changes of this one that are not saved yet repeated on it. */
  reread(): Promise<void>;
  flush(): Promise<void>;
  /** Told after any change of the above. */
  onChange(listener: () => void): void;
}

/** How many items are known by the order they were played in. */
const LATELY_MAX = 200;

/** The kept order of the items played last; none when it is not a list any more: the dates are left to go by. */
function latelyIn(text: string | null | undefined): string[] {
  try {
    const read: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(read) ? read.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** The kept places, by item; none when it is not a list any more: every piece opens at its start. */
function placesIn(text: string | null | undefined): [string, string][] {
  try {
    const read: unknown = JSON.parse(text ?? "[]");
    return (Array.isArray(read) ? (read as unknown[]) : []).filter((x): x is [string, string] => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === "string"));
  } catch {
    return [];
  }
}

export function createCore(deps: SessionDeps): Core {
  const changed = createEmitter();
  let profile = newProfile();
  /** Changes made before the profile was read, to repeat on it; `undefined` once it has been. */
  let early: ((profile: Profile) => Profile)[] | undefined = [];
  /** The changes the storage does not have yet, to repeat on what another tab saved in the meantime. */
  let unwritten: ((profile: Profile) => Profile)[] = [];
  /** How many writes have been done: one done during a read may be missing from what was read. */
  let writes = 0;
  let settingsOpen = false;
  let tempo = DEFAULT_TEMPO;
  let screen: Screen = "library";
  /** What the storage cannot keep, and what was wrong with the saved profile: one is taken back without the other. */
  let storageNotice: string | null = null;
  let unreadNotice: string | null = null;
  let toast: { id: number; text: string; undo?: boolean; large?: boolean } | null = null;
  let toastUndo: (() => Promise<Outcome>) | null = null;
  let toastTimer: unknown;
  let toasts = 0;
  let instrument: { tuning: readonly number[]; capo: number; value: Instrument } | undefined;
  let borrowed: Instrument | null = null;
  let lately: readonly string[] | undefined;
  let places: Readonly<Record<string, string>> | undefined;

  const storage = createFallbackStorage({
    open: deps.openStorage,
    setTimeout: deps.setTimeout,
    clearTimeout: deps.clearTimeout,
    onNotice(text) {
      if (storageNotice === text) return;
      storageNotice = text;
      changed.emit();
    },
  });
  /** The profile the storage has; `undefined` while it has none of this visit. */
  let saved: Profile | undefined;
  /**
   * While the stored profile could not be loaded, the unsaved copy is left as it is: one written now could beat a good
   * stored profile at the next start, and one already there is newer than what is stored.
   */
  const keepUnsaved = (): boolean => storage.profileUnread?.() === true;
  const save = async (): Promise<void> => {
    const writing = profile;
    const count = unwritten.length;
    await storage.putProfile(writing);
    // Only memory took it: the unsaved copy is what the next start will have, and `flush` goes on writing it.
    if (storage.profileOwed?.() === true) return;
    saved = writing;
    writes++;
    unwritten = writing === profile ? [] : unwritten.slice(count);
    if (writing === profile && !keepUnsaved()) deps.unsaved.set(null);
    deps.tabs?.tell();
  };
  const saver = createSaver(save, {
    now: deps.clock.perfNow,
    setTimeout: deps.setTimeout,
    clearTimeout: deps.clearTimeout,
  });

  const core: Core = {
    deps,
    storage,
    profile: () => profile,
    settings: () => profile.settings,
    updateProfile(change) {
      profile = change(profile);
      if (early === undefined) {
        unwritten.push(change);
        saver.schedule();
      } else early.push(change);
      changed.emit();
    },
    updateSettings(patch) {
      if (patch.tuning !== undefined || patch.capo !== undefined) borrowed = null;
      core.updateProfile((p) => ({ ...p, settings: { ...p.settings, ...patch } }));
    },
    updateStats: (id, change) =>
      core.updateProfile((p) => ({
        ...p,
        items: { ...p.items, [id]: change(Object.hasOwn(p.items, id) ? (p.items[id] ?? emptyItemStats()) : emptyItemStats()) },
      })),
    played(id) {
      lately = undefined;
      const before = core.lately();
      if (before[0] !== id) {
        lately = [id, ...before.filter((x) => x !== id)].slice(0, LATELY_MAX);
        core.kept("played").write(JSON.stringify(lately));
      }
      const date = core.today();
      if (profile.items[id]?.lastPlayed !== date) core.updateStats(id, (s) => ({ ...s, lastPlayed: date }));
      else if (before[0] !== id) changed.emit();
    },
    lately() {
      lately ??= latelyIn(core.kept("played").read());
      return lately;
    },
    places() {
      places ??= Object.fromEntries(placesIn(core.kept("places").read()));
      return places;
    },
    keepPlace(id, text) {
      places = undefined;
      const before = core.places();
      if ((Object.hasOwn(before, id) ? before[id] : null) === text) return;
      const others = Object.entries(before).filter(([x]) => x !== id);
      const next = [...(text === null ? [] : [[id, text] as const]), ...others].slice(0, LATELY_MAX);
      places = Object.fromEntries(next);
      core.kept("places").write(JSON.stringify(next));
    },
    takeNotes(played, left) {
      lately = [...new Set([...latelyIn(played), ...core.lately()])].slice(0, LATELY_MAX);
      core.kept("played").write(JSON.stringify(lately));
      const theirs = placesIn(left);
      const here = new Set(theirs.map(([id]) => id));
      const all = [...theirs, ...Object.entries(core.places()).filter(([id]) => !here.has(id))].slice(0, LATELY_MAX);
      places = Object.fromEntries(all);
      core.kept("places").write(JSON.stringify(all));
      changed.emit();
    },
    kept: (name) => ({
      read() {
        try {
          return deps.subject?.get(name) ?? null;
        } catch {
          return null;
        }
      },
      write(text) {
        try {
          deps.subject?.set(name, text);
        } catch {
          // Blocked or full: the next visit starts from the first subject, as a new one does.
        }
      },
    }),
    settingsOpen: () => settingsOpen,
    setSettingsOpen(open) {
      if (settingsOpen === open) return;
      settingsOpen = open;
      changed.emit();
    },
    tempo: () => tempo,
    setTempo(bpm) {
      if (!Number.isFinite(bpm)) return;
      tempo = Math.min(400, Math.max(20, Math.round(bpm)));
      changed.emit();
    },
    instrument() {
      if (borrowed !== null) return borrowed;
      const { tuning, capo } = profile.settings;
      if (instrument === undefined || instrument.tuning !== tuning || instrument.capo !== capo) {
        const fallback = newProfile().settings;
        const value = instrumentOf(tuning, capo) ?? (instrumentOf(fallback.tuning, 0) as Instrument);
        instrument = { tuning, capo, value };
      }
      return instrument.value;
    },
    borrowInstrument(next) {
      borrowed = next;
      changed.emit();
    },
    borrowedNote() {
      const { tuning, capo } = profile.settings;
      if (borrowed === null || (borrowed.capo === capo && borrowed.tuning.join() === tuning.join())) return null;
      return "This link brings its own tuning and capo. Yours come back when you open Songs.";
    },
    screen: () => screen,
    setScreen(next) {
      if (screen === next) return;
      screen = next;
      if (next === "library" || next === "play") borrowed = null;
      changed.emit();
    },
    today: () => localDay(deps.clock.epochMs(), deps.clock.utcOffsetMinutes()),
    toast: () => toast,
    showToast(text, undo) {
      deps.clearTimeout(toastTimer);
      toast = undo === undefined ? { id: ++toasts, text } : { id: ++toasts, text, undo: true };
      toastUndo = undo ?? null;
      toastTimer = deps.setTimeout(core.dismissToast, undo === undefined ? toastMs(text) : noteMs(text));
      changed.emit();
    },
    announce(text) {
      core.showToast(text);
      if (toast !== null) toast = { ...toast, large: true };
      changed.emit();
    },
    holdToast(on) {
      deps.clearTimeout(toastTimer);
      if (toast === null || on) return;
      toastTimer = deps.setTimeout(core.dismissToast, toast.undo === true ? noteMs(toast.text) : toastMs(toast.text));
    },
    dismissToast() {
      deps.clearTimeout(toastTimer);
      toastUndo = null;
      if (toast === null) return;
      toast = null;
      changed.emit();
    },
    undoToast() {
      const undo = toastUndo;
      core.dismissToast();
      return undo === null ? Promise.resolve(refuse("nothing-to-undo", "There is nothing to undo.")) : undo();
    },
    notice: () => storageNotice ?? unreadNotice,
    async load() {
      const left = deps.unsaved.get();
      const newest = left === null ? undefined : importProfile(left);
      const doc = await storage.loadProfile();
      const read = doc === undefined ? undefined : migrate(doc);
      // Put aside whatever is used in its place, before anything can be saved over it.
      if (read?.ok === false) await storage.keepRejectedProfile(doc);
      if (newest?.ok === true) profile = newest.value;
      else if (read?.ok === true) profile = read.value;
      else {
        profile = newProfile();
        // The storage's own notice stands over this one until the put-aside is done.
        if (read !== undefined) {
          unreadNotice = "Your saved settings and practice log could not be read, so this starts with new ones. The old ones have been put aside, not deleted.";
        }
      }
      const changes = early ?? [];
      early = undefined;
      for (const change of changes) profile = change(profile);
      unwritten = newest?.ok === true ? [() => newest.value, ...changes] : [...changes];
      if (unwritten.length > 0) saver.schedule();
      else saved = profile;
      changed.emit();
    },
    async reread() {
      // Not before the first read, nor while this tab has what the storage would not take.
      if (early !== undefined || keepUnsaved() || storage.profileOwed?.() === true) return;
      const from = writes;
      const doc = await storage.loadProfile();
      if (writes !== from) return core.reread();
      const read = doc === undefined ? undefined : migrate(doc);
      if (read?.ok !== true) return;
      lately = undefined;
      places = undefined;
      profile = unwritten.reduce((p, change) => change(p), read.value);
      if (unwritten.length === 0) saved = profile;
      changed.emit();
    },
    flush() {
      // The page may be going away, and the database may then drop the write: a copy it cannot drop, until the write is done.
      if (early === undefined && profile !== saved && !keepUnsaved()) deps.unsaved.set(exportProfile(profile));
      return saver.flush();
    },
    onChange: (listener) => void changed.subscribe(listener),
  };
  return core;
}
