/** Practice: metronome, exercises over the lens in Explore, strumming patterns and the log. */

import type { AppState, ChordSymbol, ClickLevel, ExerciseSettings, IsoDate, MetronomeConfig, MetronomeInput, PracticeLog, SpeedTrainer, SilentBars, Subdivision } from "@gt/contracts";
import { resolveMetronome, tempoFromTaps } from "@gt/generators";
import { PROFILE_LIMITS } from "@gt/persistence";
import { addSession, dayNumber, emptyItemStats, isIsoDate, streak } from "@gt/practice";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { chordDiagramVM, exerciseVM, metronomeVM, practiceLogVM, strumGridVM, tabRibbonVM } from "@gt/viewmodels";
import { visualAudioTime } from "../audio";
import { START_LEAD_SECONDS, createScheduler } from "../transport";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_EXERCISE } from "./defaults";
import type { Explorer } from "./explore";
import type { PreparedPiece } from "./host/protocol";
import { copyLink, readLink } from "./link";
import { PRESETS, easiestVoicing, exerciseInput, exercisePiece, patternOf, strumPiece, type Made } from "./make";
import { createMetronome } from "./metronome";
import { chordOf, chordText } from "./music";
import type { Loaded } from "./play";
import { createEmitter, createMemo, createView, sameFields } from "./store";
import type { ExerciseRecipe, MadeItem } from "./storage/types";
import { typed, typedFocus } from "./typed";
import type { Outcome, PracticeBeat, PracticeCommands, PracticeFacade, PracticeState } from "./types";

const HEATMAP_WEEKS = 16;
const PREVIEW_BARS = 2;
/** Bars of a strumming pattern opened in the player. */
const STRUM_BARS = 8;
const MAX_TAPS = 8;
const LEVELS: readonly ClickLevel[] = ["accent", "normal", "soft", "silent"];
const DAY_MINUTES = 24 * 60;

/** Where "can play this" is kept among the practice figures. */
const strumKey = (id: string): string => `strum:${id}`;

export interface PracticeDeps {
  explorer: Explorer;
  /** Loads a piece into the player and shows it. */
  play(loaded: Loaded): void;
  /** Pauses the player. */
  silencePlayer(): void;
  /** Adds an exercise to the library. */
  add(item: MadeItem): void;
  /** Titles of the library items by id. */
  titles(): ReadonlyMap<string, string>;
}

export interface Practice extends PracticeFacade {
  refresh(): void;
  /** Stops the metronome and the strum preview. */
  silence(): void;
  dispose(): void;
}

/** The longest run of days in a row in a log. */
function longestStreak(log: PracticeLog): number {
  const days = Object.keys(log.days).filter(isIsoDate).map(dayNumber).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  days.forEach((d, i) => {
    run = i > 0 && d === (days[i - 1] ?? 0) + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

/** The log without a day. The best streak goes down only when that day had set it. */
function withoutDay(log: PracticeLog, date: IsoDate): PracticeLog {
  const day = log.days[date];
  const days = Object.fromEntries(Object.entries(log.days).filter(([d]) => d !== date)) as PracticeLog["days"];
  const focusMinutes = Object.fromEntries(
    Object.entries(log.focusMinutes)
      .map(([focus, minutes]) => [focus, minutes - (day?.byFocus[focus] ?? 0)] as const)
      .filter(([, minutes]) => minutes > 0),
  );
  const next = { ...log, days, focusMinutes };
  return { ...next, bestStreak: streak(log, date) === log.bestStreak ? longestStreak(next) : log.bestStreak };
}

export function createPractice(core: Core, deps: PracticeDeps): Practice {
  const { explorer } = deps;
  const memo = createMemo();
  const beats = createEmitter();
  let message: string | null = null;
  let messageField: string | null = null;
  let metronomeInput: MetronomeInput = { beatsPerBar: 4, subdivision: 1, swing: 50 };
  let taps: number[] = [];
  let exercise: ExerciseSettings = DEFAULT_EXERCISE;
  let preset = PRESETS[0] as (typeof PRESETS)[number];
  let strumChord: ChordSymbol = { root: { letter: "E", accidental: 0 }, quality: "m" };

  const audio = (): ReturnType<Core["deps"]["audio"]>["runtime"] => core.deps.audio().runtime;
  const wake = (): void => void core.deps.audio().resume()?.catch(() => undefined);

  // -------------------------------------------------------------------------
  // Metronome

  const config = (): MetronomeConfig => memo("config", [metronomeInput, core.tempo()], () => resolveMetronome({ ...metronomeInput, bpm: core.tempo() }));
  let wasRunning = false;
  const metronome = createMetronome({
    audio,
    latencyMs: () => core.settings().latencyMs,
    onTick() {
      if (metronome.running !== wasRunning) {
        wasRunning = metronome.running;
        view.refresh();
      }
      refreshBeat();
    },
  });

  function setMetronome(patch: { [K in keyof MetronomeInput]?: MetronomeInput[K] | undefined }): void {
    const next: Record<string, unknown> = { ...metronomeInput, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    metronomeInput = next as MetronomeInput;
    metronome.update(config());
    view.refresh();
    refreshBeat();
  }

  function stopMetronome(): void {
    metronome.stop();
    wasRunning = false;
    view.refresh();
    refreshBeat();
  }

  // -------------------------------------------------------------------------
  // The strum preview

  let strumming: { piece: PreparedPiece; origin: number; seconds: number } | undefined;
  let strumScheduler: ReturnType<typeof createScheduler> | undefined;

  /** One round of the pattern, for the preview. */
  const round = (): Made =>
    memo("round", [preset, strumChord, core.instrument(), core.tempo()], () => strumPiece(preset, strumChord, core.instrument(), core.tempo(), 1));

  /** Starts the preview, or carries on at the same place in a changed pattern. */
  function strum(): Outcome {
    const made = round();
    if (!made.ok) {
      stopStrum();
      return refuse(made.reason, made.message);
    }
    const a = audio();
    strumScheduler ??= createScheduler({
      now: a.clock.now,
      setInterval: a.setInterval,
      clearInterval: a.clearInterval,
      isHidden: a.isHidden,
      ...(a.onVisibilityChange === undefined ? {} : { onVisibilityChange: a.onVisibilityChange }),
      sink: a.sink,
      onTick: refreshBeat,
    });
    const { timeline } = made.value;
    const seconds = ticksToSeconds(timeline.tempo, timeline.endTick);
    const now = a.clock.now();
    const done = strumming === undefined ? 0 : ((now - strumming.origin) / strumming.seconds) % 1;
    const from = Math.max(0, done) * seconds;
    const origin = strumming === undefined ? now + START_LEAD_SECONDS : now - from;
    const strums = new Map(timeline.events.flatMap((e) => (e.strum === undefined ? [] : [[e.id, e.strum.index] as const])));
    const cut = strumming === undefined ? "none" : "unstarted";
    strumming = { piece: made.value, origin, seconds };
    strumScheduler.start(
      { sources: { timeline, loop: { a: 0, b: timeline.endTick }, speed: 1 }, origin, from, strumIndexOf: (id) => strums.get(id) },
      cut,
    );
    return OK;
  }

  function stopStrum(): void {
    if (strumming === undefined) return;
    strumming = undefined;
    strumScheduler?.stop("all");
  }

  function strumSlot(): number | null {
    if (strumming === undefined) return null;
    const { clock } = audio();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs) - strumming.origin;
    if (t < 0) return null;
    return strumGridVM(patternOf(preset), secondsToTicks(strumming.piece.timeline.tempo, t % strumming.seconds)).current;
  }

  function silence(): void {
    stopStrum();
    stopMetronome();
  }

  // -------------------------------------------------------------------------
  // What moves with the clicks

  let beat: PracticeBeat | undefined;

  function readBeat(): PracticeBeat {
    const cfg = config();
    const { click, bar, elapsedSeconds } = metronome.place();
    const index = click === null ? null : (click.beat - 1) * cfg.subdivision + click.sub;
    return {
      metronome: memo("metronome", [cfg, index, bar], () => metronomeVM(cfg, click)),
      click: index,
      bar,
      elapsedSeconds,
      strumSlot: strumSlot(),
      strumChord: null,
    };
  }

  function currentBeat(): PracticeBeat {
    const next = readBeat();
    if (beat === undefined || !sameFields(beat, next)) beat = next;
    return beat;
  }

  function refreshBeat(): void {
    const before = beat;
    if (currentBeat() !== before) beats.emit();
  }

  // -------------------------------------------------------------------------
  // Exercises

  const recipeOf = (): ExerciseRecipe | Extract<Outcome, { ok: false }> => {
    const l = explorer.exerciseLens();
    if (!l.ok) return l;
    const { tuning, capo } = core.instrument();
    return { kind: "exercise", lens: l.lens, settings: exercise, bpm: core.tempo(), tuning, capo };
  };

  interface ExerciseMade {
    recipe: ExerciseRecipe;
    title: string;
    piece: PreparedPiece;
    state: PracticeState["exercise"];
  }

  function currentExercise(): ExerciseMade | { error: Extract<Outcome, { ok: false }>; state: PracticeState["exercise"] } {
    const l = explorer.exerciseLens();
    return memo("exercise", [l.ok ? explorer.lens() : null, exercise, core.tempo(), core.instrument()], () => {
      const lensTitle = explorer.title();
      const none = { lensTitle, choice: exercise, summary: null, preview: null };
      const recipe = recipeOf();
      if ("ok" in recipe) return { error: recipe, state: { ...none, error: recipe.message } };
      const made = exercisePiece(recipe);
      if (!made.ok) return { error: refuse(made.reason, made.message), state: { ...none, error: made.message } };
      const { timeline } = made.value;
      const summary = exerciseVM(exerciseInput(recipe, timeline.instrument), timeline);
      const endTick = timeline.bars[Math.min(PREVIEW_BARS, timeline.bars.length) - 1]?.endTick ?? timeline.endTick;
      return {
        recipe,
        title: summary.title,
        piece: made.value,
        state: { lensTitle, choice: exercise, summary, preview: { ribbon: tabRibbonVM(timeline, { startTick: 0, endTick, tick: 0 }), span: { startTick: 0, endTick } }, error: null },
      };
    });
  }

  // -------------------------------------------------------------------------
  // State

  function build(): PracticeState {
    const cfg = config();
    const { items, practice: log } = core.profile();
    const today = core.today();
    const inst = core.instrument();
    const sounding = strumming !== undefined;
    const grid = memo("grid", [preset], () => strumGridVM(patternOf(preset), null));
    const chord = memo("chord", [strumChord, inst], () => {
      const v = easiestVoicing(inst, strumChord);
      return v === undefined ? null : chordDiagramVM(strumChord, v);
    });
    const patterns = memo("patterns", [items], () =>
      PRESETS.map((p) => ({ id: p.id, name: p.name, level: p.level, done: Object.hasOwn(items, strumKey(p.id)) })),
    );
    const titles = deps.titles();
    return {
      message: message ?? core.borrowedNote(),
      messageField,
      tempo: core.tempo(),
      metronome: memo("metronome state", [cfg, metronomeInput, metronome.running], () => ({
        running: metronome.running,
        beatsPerBar: cfg.beatsPerBar,
        subdivision: cfg.subdivision,
        swing: cfg.swing,
        levels: cfg.levels,
        trainer: cfg.trainer ?? null,
        silentBars: cfg.silentBars ?? null,
        timerSeconds: cfg.timerSeconds ?? null,
      })),
      exercise: currentExercise().state,
      strumming: memo("strumming", [preset, patterns, grid, strumChord, chord, sounding], () => ({
        patternId: preset.id,
        patterns,
        grid,
        chordName: chordText(strumChord),
        chord,
        sounding,
        what: "chord" as const,
        progression: null,
      })),
      log: memo("log", [log, today], () => practiceLogVM(log, today, HEATMAP_WEEKS)),
      best: memo("best", [items, titles], () =>
        [...titles]
          .flatMap(([id, title]) => {
            const s = Object.hasOwn(items, id) ? items[id] : undefined;
            return s === undefined || s.bestBpm === null ? [] : [{ id, title, bestBpm: s.bestBpm, lastPlayed: s.lastPlayed }];
          })
          .sort((a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? "")),
      ),
    };
  }

  // -------------------------------------------------------------------------
  // Commands

  function done(): { ok: true } {
    message = null;
    messageField = null;
    view.refresh();
    return OK;
  }

  /** A refusal; `field` names the input it is about, when it is about one. */
  function refused(reason: string, text: string, field?: string): Extract<Outcome, { ok: false }> {
    message = text;
    messageField = field ?? null;
    view.refresh();
    return field === undefined ? refuse(reason, text) : { ...refuse(reason, text), field };
  }

  /** A strumming change reaches a sounding preview. */
  function restrum(): void {
    if (strumming !== undefined) strum();
    refreshBeat();
  }

  const appState = (lens: AppState["lens"]): AppState => {
    const { tuning, capo } = core.settings();
    return { screen: "practice", key: core.key(), tuning, capo, lens, exercise, strumPattern: preset.text, bpm: core.tempo() };
  };

  const commands: PracticeCommands = {
    setTempo: (bpm) => core.setTempo(bpm),
    tap(atMs) {
      const now = atMs ?? core.deps.clock.perfNow();
      if (!Number.isFinite(now)) return;
      taps = [...taps, now].slice(-MAX_TAPS);
      const r = tempoFromTaps(taps, now);
      if (r.ok) core.setTempo(r.value);
    },
    setBeats: (beatsPerBar) => setMetronome({ beatsPerBar, levels: undefined }),
    setSubdivision: (subdivision: Subdivision) => setMetronome({ subdivision, levels: undefined }),
    setSwing: (swing) => setMetronome({ swing }),
    cycleAccent(index) {
      const { levels } = config();
      const level = levels[index];
      if (level === undefined) return;
      setMetronome({ levels: levels.map((l, i) => (i === index ? (LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length] ?? "normal") : l)) });
    },
    setTrainer: (trainer: SpeedTrainer | null) => setMetronome({ trainer: trainer ?? undefined }),
    setSilentBars: (bars: SilentBars | null) => setMetronome({ silentBars: bars ?? undefined }),
    setTimer: (seconds) => setMetronome({ timerSeconds: seconds === null || !(seconds > 0) ? undefined : seconds }),
    start() {
      deps.silencePlayer();
      stopStrum();
      wake();
      metronome.start(config());
      wasRunning = true;
      view.refresh();
      refreshBeat();
    },
    stop: stopMetronome,
    setExercise(patch) {
      exercise = { ...exercise, ...patch };
      done();
    },
    saveExercise(name) {
      const made = currentExercise();
      if ("error" in made) return refused(made.error.reason, made.error.message);
      const title = name?.trim() || made.title;
      deps.add({ kind: "exercise", id: core.deps.newId(), title, addedOn: core.today(), recipe: made.recipe });
      core.showToast(`Saved ${title}`);
      return done();
    },
    setPattern(id) {
      const next = PRESETS.find((p) => p.id === id);
      if (next === undefined) return refused("no-such-pattern", "That strumming pattern does not exist.");
      preset = next;
      restrum();
      return done();
    },
    setStrumChord(name) {
      const chord = chordOf(name);
      if (chord === undefined) return refused("unknown-chord", `"${name.slice(0, 20)}" is not a chord the app knows. Write it like Am7.`, "chord");
      strumChord = chord;
      restrum();
      return done();
    },
    setStrumWhat() {
      // The signature only: the implementation follows its tests.
    },
    setStrumProgression: () => refused("not-built", "Not built yet."),
    saveStrumProgression: () => refused("not-built", "Not built yet."),
    toggleStrumPreview() {
      if (strumming !== undefined) {
        stopStrum();
        done();
      } else {
        deps.silencePlayer();
        stopMetronome();
        wake();
        const r = strum();
        if (r.ok) done();
        else refused(r.reason, r.message);
      }
      refreshBeat();
    },
    toggleDone(patternId) {
      if (!PRESETS.some((p) => p.id === patternId)) return;
      const key = strumKey(patternId);
      core.updateProfile((p) => ({
        ...p,
        items: Object.hasOwn(p.items, key)
          ? Object.fromEntries(Object.entries(p.items).filter(([id]) => id !== key))
          : { ...p.items, [key]: { ...emptyItemStats(), lastPlayed: core.today() } },
      }));
    },
    openInPlayer(what) {
      if (what === "exercise") {
        const made = currentExercise();
        if ("error" in made) return refused(made.error.reason, made.error.message);
        silence();
        deps.play({ itemId: null, kind: "exercise", title: made.title, artist: null, piece: made.piece, song: null });
        return done();
      }
      const made = strumPiece(preset, strumChord, core.instrument(), core.tempo(), STRUM_BARS);
      if (!made.ok) return refused(made.reason, made.message);
      silence();
      deps.play({ itemId: null, kind: "exercise", title: `${preset.name} on ${chordText(strumChord)}`, artist: null, piece: made.value, song: null });
      return done();
    },
    logSession(minutes, focus) {
      const what = typedFocus(focus);
      if (!(minutes > 0) || minutes > DAY_MINUTES) return refused("no-minutes", "Say how many minutes you practised.", "minutes");
      if (what === "") return refused("no-focus", "Say what you practised.", "focus");
      if (what === null) return refused("no-focus", "That word cannot be used here. Say it another way.", "focus");
      const date = core.today();
      core.updateProfile((p) => ({ ...p, practice: addSession(p.practice, date, minutes, what) }));
      core.showToast(`${String(Math.round(minutes))} minutes logged`);
      return done();
    },
    setNextSessionNote(note) {
      const text = typed(note, PROFILE_LIMITS.noteChars);
      core.updateProfile((p) => {
        const practice = { ...p.practice };
        if (text === "") delete practice.nextNote;
        else practice.nextNote = text;
        return { ...p, practice };
      });
    },
    undoToday() {
      const date = core.today();
      if (!Object.hasOwn(core.profile().practice.days, date)) return refused("nothing-today", "Nothing is logged for today.");
      core.updateProfile((p) => ({ ...p, practice: withoutDay(p.practice, date) }));
      return done();
    },
    async copyLink() {
      const lens = explorer.lens();
      if (lens === null) return refused("no-scale", "The intervals in Explore cannot go in a link. Choose another lens there first.");
      const r = await copyLink(core, "practice", appState(lens));
      message = r.ok ? null : r.message;
      messageField = null;
      view.refresh();
      return r;
    },
    openLink(code) {
      const lens = explorer.lens() ?? { key: core.key(), degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false };
      const r = readLink(core, code, appState(lens));
      if (!r.ok) return refused(r.reason, r.message);
      const { state } = r;
      explorer.showLens(state.lens);
      exercise = state.exercise ?? exercise;
      preset = PRESETS.find((p) => p.text === state.strumPattern) ?? preset;
      if (state.bpm !== undefined) core.setTempo(state.bpm);
      restrum();
      message = r.note;
      messageField = null;
      view.refresh();
      return OK;
    },
  };

  const view = createView(build, commands);

  let last = { tempo: core.tempo(), instrument: core.instrument() };
  core.onChange(() => {
    const now = { tempo: core.tempo(), instrument: core.instrument() };
    if (!sameFields(last, now)) {
      if (now.tempo !== last.tempo) metronome.update(config());
      last = now;
      restrum();
    }
    view.refresh();
  });
  explorer.onStale(() => view.refresh());

  return {
    ...view,
    beat: { get: currentBeat, subscribe: beats.subscribe },
    silence,
    dispose() {
      silence();
      metronome.dispose();
      strumScheduler?.dispose();
    },
  };
}
