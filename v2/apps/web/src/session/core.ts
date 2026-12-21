/**
 * What every part of the session shares: the profile and its saving, the key,
 * the player's own instrument, the screen, and the message on screen.
 */

import type { Instrument, IsoDate, ItemStats, Key, Profile, Settings } from "@gt/contracts";
import { makeInstrument } from "@gt/fretboard";
import { exportProfile, importProfile, migrate } from "@gt/persistence";
import { emptyItemStats, localDay } from "@gt/practice";
import type { SessionDeps } from "./deps";
import { DEFAULT_KEY, DEFAULT_TEMPO, newProfile } from "./defaults";
import { createEmitter } from "./store";
import { createFallbackStorage } from "./storage/fallback";
import { createSaver } from "./storage/saver";
import type { AppStorage } from "./storage/types";
import type { Outcome, Screen } from "./types";

/** How long a message stays, ms. */
const TOAST_MS = 2500;
/** Frets from the nut to the end of the neck, as the importer counts them. */
const NECK_FRETS = 24;

export const OK: { ok: true } = { ok: true };
export const refuse = (reason: string, message: string): Extract<Outcome, { ok: false }> => ({ ok: false, reason, message });

/** The instrument with a tuning and capo, or `undefined` when there is no such instrument. */
export function instrumentOf(tuning: readonly number[], capo: number): Instrument | undefined {
  const r = makeInstrument(tuning, capo, NECK_FRETS - capo);
  return r.ok ? r.value : undefined;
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
  key(): Key;
  setKey(key: Key): void;
  /** The one practice tempo. */
  tempo(): number;
  setTempo(bpm: number): void;
  /** The instrument of the settings. */
  instrument(): Instrument;
  screen(): Screen;
  /** Records the screen the app frame shows. */
  setScreen(screen: Screen): void;
  /** True on a phone held upright: the neck is drawn upright. */
  upright(): boolean;
  setUpright(on: boolean): void;
  today(): IsoDate;
  toast(): { id: number; text: string } | null;
  showToast(text: string): void;
  dismissToast(): void;
  notice(): string | null;
  /** Reads the profile; changes made meanwhile are kept on top of it. */
  load(): Promise<void>;
  flush(): Promise<void>;
  /** Told after any change of the above. */
  onChange(listener: () => void): void;
}

export function createCore(deps: SessionDeps): Core {
  const changed = createEmitter();
  let profile = newProfile();
  /** Changes made before the profile was read, to repeat on it; `undefined` once it has been. */
  let early: ((profile: Profile) => Profile)[] | undefined = [];
  let key = DEFAULT_KEY;
  let tempo = DEFAULT_TEMPO;
  let screen: Screen = "library";
  let upright = false;
  let notice: string | null = null;
  let toast: { id: number; text: string } | null = null;
  let toastTimer: unknown;
  let toasts = 0;
  let instrument: { tuning: readonly number[]; capo: number; value: Instrument } | undefined;

  const storage = createFallbackStorage({
    open: deps.openStorage,
    setTimeout: deps.setTimeout,
    clearTimeout: deps.clearTimeout,
    onNotice(text) {
      if (notice === text) return;
      notice = text;
      changed.emit();
    },
  });
  /** The profile the storage has; `undefined` while it has none of this visit. */
  let saved: Profile | undefined;
  const save = async (): Promise<void> => {
    const writing = profile;
    await storage.putProfile(writing);
    saved = writing;
    if (writing === profile) deps.unsaved.set(null);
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
      if (early === undefined) saver.schedule();
      else early.push(change);
      changed.emit();
    },
    updateSettings: (patch) => core.updateProfile((p) => ({ ...p, settings: { ...p.settings, ...patch } })),
    updateStats: (id, change) =>
      core.updateProfile((p) => ({
        ...p,
        items: { ...p.items, [id]: change(Object.hasOwn(p.items, id) ? (p.items[id] ?? emptyItemStats()) : emptyItemStats()) },
      })),
    key: () => key,
    setKey(next) {
      key = next;
      changed.emit();
    },
    tempo: () => tempo,
    setTempo(bpm) {
      if (!Number.isFinite(bpm)) return;
      tempo = Math.min(400, Math.max(20, Math.round(bpm)));
      changed.emit();
    },
    instrument() {
      const { tuning, capo } = profile.settings;
      if (instrument === undefined || instrument.tuning !== tuning || instrument.capo !== capo) {
        const fallback = newProfile().settings;
        const value = instrumentOf(tuning, capo) ?? (instrumentOf(fallback.tuning, 0) as Instrument);
        instrument = { tuning, capo, value };
      }
      return instrument.value;
    },
    screen: () => screen,
    setScreen(next) {
      if (screen === next) return;
      screen = next;
      changed.emit();
    },
    upright: () => upright,
    setUpright(on) {
      if (upright === on) return;
      upright = on;
      changed.emit();
    },
    today: () => localDay(deps.clock.epochMs(), deps.clock.utcOffsetMinutes()),
    toast: () => toast,
    showToast(text) {
      deps.clearTimeout(toastTimer);
      toast = { id: ++toasts, text };
      toastTimer = deps.setTimeout(core.dismissToast, TOAST_MS);
      changed.emit();
    },
    dismissToast() {
      deps.clearTimeout(toastTimer);
      if (toast === null) return;
      toast = null;
      changed.emit();
    },
    notice: () => notice,
    async load() {
      const left = deps.unsaved.get();
      const newest = left === null ? undefined : importProfile(left);
      const doc = await storage.loadProfile();
      const read = doc === undefined ? undefined : migrate(doc);
      if (newest?.ok === true) profile = newest.value;
      else if (read?.ok === true) profile = read.value;
      else {
        profile = newProfile();
        if (read !== undefined) {
          await storage.keepRejectedProfile(doc);
          notice ??= "Your saved settings and practice log could not be read, so this starts with new ones. The old ones have been put aside, not deleted.";
        }
      }
      const changes = early ?? [];
      early = undefined;
      for (const change of changes) profile = change(profile);
      if (changes.length > 0 || newest?.ok === true) saver.schedule();
      else saved = profile;
      changed.emit();
    },
    flush() {
      // The page may be going away, and the database may then drop the write: a copy it cannot drop, until the write is done.
      if (early === undefined && profile !== saved) deps.unsaved.set(exportProfile(profile));
      return saver.flush();
    },
    onChange: (listener) => void changed.subscribe(listener),
  };
  return core;
}
