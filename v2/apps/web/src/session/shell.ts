/** The shell: context bar, settings, calibration, profile file, messages, hands-free keys and layout class. */

import type { ContextVM, Instrument, Profile, TuningId } from "@gt/contracts";
import { TUNINGS } from "@gt/fretboard";
import { migrate } from "@gt/persistence";
import { contextVM } from "@gt/viewmodels";
import { clampLatencyOffsetMs } from "../audio";
import type { Runtime } from "../transport";
import { SESSIONS_NOTE, holdsOf, readCopy, writeCopy, type Copy } from "./copy";
import { labelsIn } from "./defaults";
import { OK, playableInstrument, refuse, type Core } from "./core";
import { FIRST_KEY } from "./keys";
import { bindingFor, keyMapOf } from "./keymap";
import { songFileName, type Library } from "./library";
import { LISTS_NOTE } from "./lists";
import { midiLetter } from "./music";
import { oneText } from "./oneText";
import type { Player } from "./play";
import type { Practice } from "./practice";
import { SHORT, layoutOf } from "./responsive";
import { createEmitter, createMemo, createView } from "./store";
import { presetName, sameInstrument } from "./tuning";
import type { FileLike, KeyAction, LayoutClass, Option, Outcome, Screen, ShellCommands, ShellFacade, ShellState } from "./types";

const MAX_CAPO = 12;
/** Taps before a measurement counts. */
const MIN_TAPS = 8;
const SPEED_STEP = 0.05;
/** Milliseconds the sound may be held back, while something plays, before the player is told. */
const LOCK_WAIT_MS = 600;

const TUNING_OPTIONS: Option<TuningId>[] = Object.values(TUNINGS).map((t) => ({ value: t.id, label: t.name }));

/** The tuning with its capo: "Drop D, capo 2"; the capo alone on standard tuning. */
const tuningWords = ({ tuningLabel, capo }: Pick<ContextVM, "tuningLabel" | "capo">): string => (capo === 0 ? tuningLabel : tuningLabel.startsWith("Standard") ? `Capo ${String(capo)}` : `${tuningLabel}, capo ${String(capo)}`);

/** The view-model with the preset's name where the strings are one, whatever the octave the file wrote them in. */
const named = (vm: ContextVM, instrument: Instrument): ContextVM => {
  const name = presetName(instrument.tuning);
  return name === undefined || name === vm.tuningLabel ? vm : { ...vm, tuningLabel: name };
};

const noteName = (midi: number): string => `${midiLetter(midi)}${String(Math.floor(midi / 12) - 1)}`;

export interface Shell extends ShellFacade {
  refresh(): void;
  /** Says what the app opened on after a bare address, or takes the line away with `null`. */
  setRestored(restored: ShellState["restored"]): void;
  /** A screen is shown: a line about what was restored on another screen goes. */
  shown(screen: Screen): void;
  setWindowSize(width: number, height: number, textScale?: number, touch?: boolean): void;
  dispose(): void;
}

const NOT_MEASURING: ShellState["calibration"] = { running: false, taps: 0, tapsNeeded: MIN_TAPS, suggestedMs: null, message: null };

/** What the session does for starting over; the parts it needs are the session's. */
export interface ShellDeps {
  player: Player;
  practice: Pick<Practice, "subscribe" | "reread"> & { /** Whether something is practiced just now. */ playing(): boolean };
  /** The Library, once it has been read. */
  library(): Promise<Pick<Library, "gather" | "takeIn" | "takeLists">>;
  silence(): void;
  /** Puts a screen back to a beginning. */
  startOver(screen: Screen): void;
}

export function createShell(core: Core, deps: ShellDeps): Shell {
  const { player } = deps;
  const memo = createMemo();
  const flashes = createEmitter();
  let layout: LayoutClass = "stand";
  let size = { width: 1180, height: 820 };
  let calibration = NOT_MEASURING;
  let lent: { runtime: Runtime; stop(): void } | undefined;
  let flash = false;
  let backupOpen = false;
  /** Starts or stops the drill of the page that is open; `null` where there is none. */
  let drill: (() => void) | null = null;
  let soundLocked = false;
  let lockTimer: unknown;
  let said: { id: number; text: string } | null = null;
  let saidCount = 0;
  let saidTimer: unknown;
  let restored: ShellState["restored"] = null;
  // CX-08: pressing OK on the short-window notice is kept on the device, in the place each screen keeps its subject.
  const noticeKept = core.kept("short-notice");
  let noticeDone: boolean | undefined;
  const shortNoticeDone = (): boolean => (noticeDone ??= noticeKept.read() !== null);

  /** Puts a line into the status line for screen readers; it is taken away again after a while. */
  function say(text: string): void {
    core.deps.clearTimeout(saidTimer);
    said = { id: ++saidCount, text };
    saidTimer = core.deps.setTimeout(() => {
      said = null;
      view.refresh();
    }, 4000);
    view.refresh();
  }

  /** Something is meant to sound, and the browser holds the sound back. */
  const held = (): boolean =>
    (player.getState().transport?.playing === true || deps.practice.playing()) && core.deps.soundWatch?.running() === false;

  /** Locks only after a pause, so that the tap that starts the sound has time to unlock it; unlocks at once. */
  function watchSound(): void {
    if (!held()) {
      core.deps.clearTimeout(lockTimer);
      lockTimer = undefined;
      if (soundLocked) {
        soundLocked = false;
        view.refresh();
      }
    } else if (!soundLocked && lockTimer === undefined) {
      lockTimer = core.deps.setTimeout(() => {
        lockTimer = undefined;
        soundLocked = held();
        if (soundLocked) view.refresh();
      }, LOCK_WAIT_MS);
    }
  }

  function build(): ShellState {
    const settings = core.settings();
    const adopted = player.adopted();
    const own = core.instrument();
    const instrument = adopted?.instrument ?? own;
    const locked = adopted !== null;
    return {
      screen: core.screen(),
      layout,
      window: size,
      instrument: memo("instrument", [instrument, locked, own], () => {
        // The key of the view-model is not used here: a key belongs to a screen.
        const vm = named(contextVM(FIRST_KEY, instrument, locked ? "track" : "user"), instrument);
        const tuningId = Object.values(TUNINGS).find((t) => t.tuning.length === instrument.tuning.length && t.tuning.every((m, i) => m === instrument.tuning[i]))?.id ?? null;
        const ownVm = named(contextVM(FIRST_KEY, own, "user"), own);
        return {
          tuningLabel: vm.tuningLabel,
          capo: vm.capo,
          words: tuningWords(vm),
          standard: tuningId === "standard" && vm.capo === 0,
          tunings: TUNING_OPTIONS,
          tuningId,
          strings: instrument.tuning.map((midi, i) => ({ string: i + 1, note: noteName(midi) })),
          locked,
          ownWords: tuningWords(ownVm),
          ownSame: sameInstrument(instrument, own),
        };
      }),
      settingsOpen: core.settingsOpen(),
      backupOpen,
      settings: memo("settings", [settings.handedness, settings.latencyMs, settings.labels, settings.chordLabels, settings.shortcutKeys, settings.theme], () => ({
        handedness: settings.handedness,
        latencyMs: settings.latencyMs,
        labels: { chords: labelsIn(settings, "chords"), scales: labelsIn(settings, "scales") },
        shortcutKeys: settings.shortcutKeys ?? "all",
        theme: settings.theme ?? "system",
      })),
      calibration,
      toast: core.toast(),
      said,
      storageNotice: core.notice(),
      shortNotice: size.height < SHORT && layout !== "narrow" && !shortNoticeDone(),
      restored,
      sound: soundLocked ? "locked" : "ready",
      keyMap: keyMapOf(settings.shortcutKeys ?? "all"),
    };
  }

  // -------------------------------------------------------------------------
  // Calibration

  function setCalibration(patch: Partial<ShellState["calibration"]>): void {
    calibration = { ...calibration, ...patch };
    view.refresh();
  }

  function setFlash(on: boolean): void {
    if (flash === on) return;
    flash = on;
    flashes.emit();
  }

  /** Gives the runtime back. */
  function endCalibration(): void {
    lent?.stop();
    lent = undefined;
    setFlash(false);
  }

  function setInstrument(tuning: readonly number[], capo: number): Outcome {
    if (player.adopted() !== null) return refuse("locked", "This piece brings its own tuning and capo. Yours come back when you leave Play.");
    if (playableInstrument(tuning, capo) === undefined) {
      return refuse("no-such-tuning", "The strings cannot be tuned like that.");
    }
    core.updateSettings({ tuning: [...tuning], capo });
    return OK;
  }

  /** The small texts of this device that go into a copy, but for `lately` and `places`, which the core puts together with its own. */
  const NOTES = [SESSIONS_NOTE, "practice-drills"] as const;

  /** Everything, as it is now. */
  async function copyNow(): Promise<Copy> {
    const { items, goneDemos } = await (await deps.library()).gather();
    const kept = [...NOTES, "played", "places", LISTS_NOTE].map((name) => [name, core.kept(name).read()] as const);
    const chosen = Object.entries(core.deps.choices ?? {}).map(([name, note]) => [`choice-${name}`, note.get()] as const);
    const notes = Object.fromEntries([...kept, ...chosen].filter((x): x is [string, string] => x[1] !== null));
    return { savedOn: core.today(), profile: core.profile(), items, goneDemos, notes };
  }

  /** The profile of a copy, with the views and the figures that only this device has. `replaced` names the item each of those is about now. */
  function mergedProfile(copy: Profile, here: Profile, replaced: ReadonlyMap<string, string> = new Map()): Profile {
    const views = new Set(copy.savedLenses.flatMap((l) => [l.id, oneText([l.name, l.lens])]));
    const merged: Profile = {
      ...copy,
      items: { ...Object.fromEntries(Object.entries(here.items).map(([id, stats]) => [replaced.get(id) ?? id, stats])), ...copy.items },
      savedLenses: [...copy.savedLenses, ...here.savedLenses.filter((l) => !views.has(l.id) && !views.has(oneText([l.name, l.lens])))],
    };
    // Over what a profile may hold it would be refused as a whole at the next visit.
    return migrate(merged).ok ? merged : copy;
  }

  async function loadCopy(file: FileLike): Promise<Outcome> {
    const r = await readCopy(file);
    if (!r.ok) return r;
    // What sounds writes its minutes into the history when it ends: before the history is another one.
    deps.silence();
    if ("profile" in r) {
      core.updateProfile((here) => mergedProfile(r.profile, here));
      return OK;
    }
    const { items, goneDemos, notes, profile } = r.copy;
    const taken = await (await deps.library()).takeIn(items, goneDemos);
    if (!taken.ok) return taken;
    for (const name of NOTES) core.kept(name).write(notes[name] ?? null);
    core.takeNotes(notes.played, notes.places);
    if (notes[LISTS_NOTE] !== undefined) (await deps.library()).takeLists(notes[LISTS_NOTE], taken.replaced);
    core.updateProfile((here) => mergedProfile(profile, here, taken.replaced));
    deps.practice.reread();
    for (const [name, note] of Object.entries(core.deps.choices ?? {})) {
      const text = notes[`choice-${name}`];
      if (text !== undefined) note.set(text);
    }
    await core.flush();
    return OK;
  }

  // -------------------------------------------------------------------------
  // Keys

  function run(action: KeyAction): void {
    const { commands } = player;
    const t = player.getState().transport;
    const step = t?.clockMode === "step";
    const tempo = (by: number): void => {
      commands.setSpeed(Math.min(1, Math.max(0.25, Math.round(((t?.speed ?? 1) + by) * 100) / 100)));
      core.announce(`${String(Math.round(player.getState().transport?.tempo ?? 0))} bpm`);
    };
    switch (action) {
      case "toggle-play":
      case "advance":
        if (step) commands.stepForward();
        else if (t?.playing === true) {
          commands.pause();
          core.announce("Paused");
        } else {
          commands.play();
          core.announce("Playing");
        }
        return;
      case "back":
        if (step) commands.stepBack();
        else {
          commands.backToStart();
          core.announce(t?.loop === null || t?.loop === undefined ? "Back to the start" : "Back to the loop's start");
        }
        return;
      case "faster":
        if (step) commands.stepForward();
        else tempo(SPEED_STEP);
        return;
      case "slower":
        if (step) commands.stepBack();
        else tempo(-SPEED_STEP);
        return;
      case "loop-bar":
        commands.loopCurrentBar();
        core.announce(player.getState().transport?.loop === null ? "Loop off" : `Looping bar ${String(player.getState().transport?.bar ?? 1)}`);
        return;
      case "toggle-stage":
        commands.toggleStage();
    }
  }

  const commands: ShellCommands = {
    openScreen: (screen) => core.deps.navigate(screen),
    openSettings: () => core.setSettingsOpen(true),
    closeSettings: () => core.setSettingsOpen(false),
    openBackup() {
      backupOpen = true;
      view.refresh();
    },
    closeBackup() {
      backupOpen = false;
      view.refresh();
    },
    setTuning: (id) => setInstrument(TUNINGS[id].tuning, core.instrument().capo),
    tuneString: (string, semitones) =>
      setInstrument(
        core.instrument().tuning.map((m, i) => (i + 1 === string ? m + Math.round(semitones) : m)),
        core.instrument().capo,
      ),
    setCapo(fret) {
      if (!Number.isInteger(fret) || fret < 0 || fret > MAX_CAPO) return refuse("no-such-capo", `The capo goes from fret 0 (none) to fret ${String(MAX_CAPO)}.`);
      return setInstrument(core.instrument().tuning, fret);
    },
    setLabelMode: (labels, group) => core.updateSettings(group === "chords" ? { chordLabels: labels } : { labels }),
    setHandedness: (handedness) => core.updateSettings({ handedness }),
    setLatency(ms) {
      if (Number.isFinite(ms)) core.updateSettings({ latencyMs: Math.round(clampLatencyOffsetMs(ms)) });
    },
    setShortcutKeys: (shortcutKeys) => core.updateSettings({ shortcutKeys }),
    setTheme: (theme) => core.updateSettings({ theme }),
    startCalibration() {
      endCalibration();
      deps.silence();
      void core.deps.audio().resume()?.catch(() => undefined);
      const { runtime, release } = player.borrowRuntime();
      const unsubscribe = runtime.subscribe(() => setFlash(runtime.getSnapshot().flash));
      lent = {
        runtime,
        stop() {
          unsubscribe();
          runtime.cancelCalibration();
          release();
        },
      };
      calibration = { ...NOT_MEASURING, running: true };
      runtime.startCalibration();
      view.refresh();
    },
    tapCalibration(atMs) {
      if (lent === undefined || !Number.isFinite(atMs)) return;
      lent.runtime.tapAt(atMs);
      const taps = calibration.taps + 1;
      setCalibration({ taps, tapsNeeded: Math.max(0, MIN_TAPS - taps), message: null });
    },
    finishCalibration() {
      if (lent === undefined) return refuse("not-measuring", "Start the click first.");
      if (calibration.tapsNeeded > 0) {
        const message = `Tap along ${String(calibration.tapsNeeded)} more times.`;
        setCalibration({ message });
        return refuse("not-enough-taps", message);
      }
      const { suggestedOffsetMs } = lent.runtime.finishCalibration();
      endCalibration();
      if (suggestedOffsetMs === undefined) {
        const message = "The taps did not match the clicks. Try again and tap on every click.";
        setCalibration({ ...NOT_MEASURING, message });
        return refuse("no-match", message);
      }
      setCalibration({ running: false, suggestedMs: Math.round(suggestedOffsetMs) });
      return OK;
    },
    cancelCalibration() {
      endCalibration();
      setCalibration(NOT_MEASURING);
    },
    applyCalibration() {
      const { suggestedMs } = calibration;
      if (suggestedMs === null) return;
      commands.setLatency(suggestedMs);
      setCalibration(NOT_MEASURING);
    },
    async saveCopy() {
      const copy = await copyNow();
      const made = writeCopy(copy, songFileName);
      if (!made.ok) return made;
      core.deps.saveFile(`guitar-tutor-backup-${core.today()}.gtbackup`, "application/octet-stream", made.bytes);
      return { ok: true, holds: holdsOf(copy) };
    },
    async checkCopy(file) {
      const r = await readCopy(file);
      if (!r.ok) return r;
      return { ok: true, holds: "copy" in r ? holdsOf(r.copy, r.unread) : null };
    },
    loadCopy,
    startOver() {
      const screen = restored?.screen ?? core.screen();
      restored = null;
      deps.startOver(screen);
      view.refresh();
    },
    dismissRestored() {
      if (restored === null) return;
      restored = null;
      view.refresh();
    },
    dismissShortNotice() {
      noticeDone = true;
      noticeKept.write("done");
      view.refresh();
    },
    dismissToast: () => core.dismissToast(),
    holdToast: (on) => core.holdToast(on),
    undoToast: () => core.undoToast(),
    unlockSound() {
      void core.deps.audio().resume()?.catch(() => undefined);
    },
    setDrillKey(toggle) {
      drill = toggle;
    },
    pressKey(press) {
      const binding = bindingFor(press, core.screen(), keyMapOf(core.settings().shortcutKeys ?? "all"));
      if (binding === undefined || lent !== undefined) return false;
      if (core.screen() === "practice") {
        // The page of the practice cards has nothing to start.
        if (drill === null) return false;
        drill();
        return true;
      }
      if (player.getState().status !== "ready") return false;
      run(binding.action);
      return true;
    },
  };

  const view = createView(build, commands);
  core.onChange(() => view.refresh());
  // Stage is announced here, so that the key and the button say it alike, once.
  let wasStage = player.getState().stage;
  player.onStale(() => {
    const stage = player.getState().stage;
    if (stage !== wasStage) {
      wasStage = stage;
      say(stage ? "Stand view on" : "Stand view off");
    }
    watchSound();
    view.refresh();
  });
  deps.practice.subscribe(watchSound);
  core.deps.soundWatch?.subscribe(watchSound);

  return {
    ...view,
    flash: { get: () => flash, subscribe: flashes.subscribe },
    setRestored(next) {
      restored = next;
      view.refresh();
    },
    shown(screen) {
      if (restored === null || restored.screen === screen) return;
      restored = null;
      view.refresh();
    },
    setWindowSize(width, height, textScale = 1, touch = true) {
      if (size.width !== width || size.height !== height) size = { width, height };
      // Enlarged text has less room across, and takes the class of a narrower window; a window under 600 px wide is narrow whatever the text.
      layout = layoutOf(width, height, textScale, touch);
      view.refresh();
    },
    dispose() {
      core.deps.clearTimeout(lockTimer);
      core.deps.clearTimeout(saidTimer);
      endCalibration();
    },
  };
}
