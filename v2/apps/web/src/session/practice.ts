/** Practice: metronome, exercises over the lens in Explore, strumming patterns and the log. */

import type { AppState, ChordSymbol, ClickLevel, FretboardFrame, ExerciseSettings, IsoDate, Key, MetronomeConfig, MetronomeInput, PracticeLog, SpeedTrainer, SilentBars, Subdivision } from "@gt/contracts";
import { resolveMetronome, tempoFromTaps, trainerTempo } from "@gt/generators";
import { frameAt, viewportFor } from "@gt/lens";
import { PROFILE_LIMITS } from "@gt/persistence";
import { addSession, dayNumber, emptyItemStats, isIsoDate, streak } from "@gt/practice";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { PROGRESSION_PRESETS, resolvePreset } from "@gt/theory";
import { chordDiagramVM, exerciseVM, metronomeVM, practiceLogVM, progressionVM, strumGridVM, tabRibbonVM } from "@gt/viewmodels";
import { visualAudioTime } from "../audio";
import { START_LEAD_SECONDS, createRuntime, createScheduler, type Runtime } from "../transport";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_EXERCISE } from "./defaults";
import type { Explorer } from "./explore";
import { FIRST_KEY, keyChoice, readJson, readKey } from "./keys";
import type { PreparedPiece } from "./host/protocol";
import { copyLink, readLink } from "./link";
import { PRESETS, easiestVoicing, exerciseInput, exercisePiece, patternOf, progressionPiece, progressionRecipe, strumPiece, voiceChords, type Made, type VoicedChord } from "./make";
import { createMetronome } from "./metronome";
import { TONICS, chordOf, chordText, noteText } from "./music";
import type { Loaded } from "./play";
import { createEmitter, createMemo, createView, sameFields } from "./store";
import { createStableVMs } from "./host/stableVMs";
import { colorByIn, fingersOf, pictureOf } from "./picture";
import type { ExerciseRecipe, MadeItem, ProgressionRecipe } from "./storage/types";
import { typed, typedFocus } from "./typed";
import type { Outcome, PlayFrame, PracticeBeat, PracticeCommands, PracticeFacade, PracticeState, StrumChordState } from "./types";

const HEATMAP_WEEKS = 16;
const PREVIEW_BARS = 2;
/** Bars of a strumming pattern opened in the player. */
const STRUM_BARS = 8;
const MAX_TAPS = 8;
const LEVELS: readonly ClickLevel[] = ["accent", "normal", "soft", "silent"];
const DAY_MINUTES = 24 * 60;
/** The slowest the transport plays a piece: a quarter of the speed it was made at. */
const MIN_SPEED = 0.25;

/**
 * The speed trainer over a tempo, for what is played from a piece and not from clicks. The piece is made at `ref`,
 * the fastest tempo of the run, and the transport slows it down: `at(bars)` is the tempo after `bars` bars played,
 * never below a quarter of `ref`, which is as slow as the transport goes.
 */
interface Pace {
  ref: number;
  at(bars: number): number;
  /** The speed that gives `at(bars)` on a piece made at `ref`. */
  speedAt(bars: number): number;
}

/** Where "can play this" is kept among the practice figures. */
const strumKey = (id: string): string => `strum:${id}`;

export interface PracticeDeps {
  /** Explore's own view: Practice reads it only when it is handed over ("Practice this"), and hands a copy back ("Show in Explore"). */
  explorer: Explorer;
  /** The drill's own view, which Practice owns: its lens, position and key. Nothing Explore shows is read from it. */
  drill: Explorer;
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

/** The tick each chord starts at, given the bars of the piece and how many bars each chord has. */
function chordStarts(bars: readonly { startTick: number }[], lengths: readonly number[]): number[] {
  let bar = 0;
  return lengths.map((length) => {
    const at = bars[bar]?.startTick ?? 0;
    bar += length;
    return at;
  });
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
  const { explorer, drill } = deps;
  const keptStrum = core.kept("practice-strumming");
  const memo = createMemo();
  const beats = createEmitter();
  let message: string | null = null;
  let messageField: string | null = null;
  let startFocus = false;
  let metronomeInput: MetronomeInput = { beatsPerBar: 4, subdivision: 1, swing: 50 };
  let taps: number[] = [];
  let exercise: ExerciseSettings = DEFAULT_EXERCISE;
  let preset = PRESETS[0] as (typeof PRESETS)[number];
  let strumChord: ChordSymbol = { root: { letter: "E", accidental: 0 }, quality: "m" };
  let strumWhat: "chord" | "progression" = "chord";
  let strumProgressionId = PROGRESSION_PRESETS[0]?.id ?? "";
  /** The key of the strummed progression: Practice's own, kept on the device. */
  let strumOwnKey: Key = readKey((readJson(keptStrum.read()) as { key?: unknown } | undefined)?.key) ?? FIRST_KEY;

  const audio = (): ReturnType<Core["deps"]["audio"]>["runtime"] => core.deps.audio().runtime;
  const wake = (): void => void core.deps.audio().resume()?.catch(() => undefined);

  // -------------------------------------------------------------------------
  // Metronome

  const config = (): MetronomeConfig => memo("config", [metronomeInput, core.tempo()], () => resolveMetronome({ ...metronomeInput, bpm: core.tempo() }));
  /** The speed trainer of the metronome, over the practice tempo, for the strumming and the exercise. */
  function paceOf(bpm: number): Pace {
    const trainer = config().trainer;
    const climbing = trainer !== undefined && trainer.step > 0 && trainer.target > bpm;
    const ref = climbing ? trainer.target : bpm;
    const at = (bars: number): number => {
      const tempo = trainer === undefined ? bpm : trainerTempo({ ...config(), bpm }, Math.max(0, Math.floor(bars)) + 1);
      return Math.max(Math.round(ref * MIN_SPEED), tempo);
    };
    return { ref, at, speedAt: (bars) => Math.min(1, at(bars) / ref) };
  }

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

  /**
   * What sounds of the strumming. `starts` is the tick each chord of a progression starts at, `null` for the one chord.
   * The piece is made at the fastest tempo of the run and played at `speed` of it, so `loopSeconds` is one round as it
   * sounds. `bars0` bars had been played at `at0` (context time): the bars since are counted on from there.
   */
  let strumming:
    | { piece: PreparedPiece; origin: number; loopSeconds: number; speed: number; bars: number; starts: readonly number[] | null; bars0: number; at0: number }
    | undefined;
  let strumScheduler: ReturnType<typeof createScheduler> | undefined;

  /** One round of the pattern, for the preview, made at `bpm`. */
  const round = (bpm: number): Made =>
    memo("round", [preset, strumChord, core.instrument(), bpm], () => strumPiece(preset, strumChord, core.instrument(), bpm, 1));

  /** The chords of the progression in the key, with what is shown of each. Nothing here depends on the tempo or the pattern. */
  interface StrumChords {
    found: (typeof PROGRESSION_PRESETS)[number] | undefined;
    key: Key;
    chords: { chord: ChordSymbol; bars: number }[];
    picks: readonly VoicedChord[];
    shown: StrumChordState[];
    keyLabel: string;
    title: string;
    /** What is wrong with the preset in this key, in words. */
    error: string | null;
  }

  const strumChords = (): StrumChords =>
    memo("strum chords", [strumProgressionId, strumOwnKey, core.instrument()], () => {
      const key = strumOwnKey;
      const found = PROGRESSION_PRESETS.find((p) => p.id === strumProgressionId);
      const resolved = found === undefined ? undefined : resolvePreset(found, key);
      if (found === undefined || resolved === undefined || !resolved.ok) {
        const label = progressionVM(key, [], null).keyLabel;
        return { found, key, chords: [], picks: [], shown: [], keyLabel: label, title: label, error: "This progression does not exist in this key." };
      }
      const chords = resolved.value.map((chord, i) => ({ chord, bars: found.bars?.[i] ?? 1 }));
      const picks = voiceChords(core.instrument(), chords.map((c) => ({ chord: c.chord, voicing: null })));
      const vm = progressionVM(key, chords.map((c) => ({ chord: c.chord, beats: c.bars })), null);
      const shown = vm.chords.map((c, i) => {
        const v = picks[i];
        const voicing = v?.options[v.pick];
        return { name: c.name, numeral: c.numeral, bars: chords[i]?.bars ?? 1, diagram: voicing === undefined || v === undefined ? null : chordDiagramVM(v.chord, voicing) };
      });
      return { found, key, chords, picks, shown, keyLabel: vm.keyLabel, title: `${found.name} in ${vm.keyLabel}`, error: null };
    });

  /** The progression as one piece, strummed in the pattern at `bpm`, the way the builder of the Library makes it. */
  const strumProgression = (bpm: number = core.tempo()): { recipe: ProgressionRecipe | null; made: Made } => {
    const c = strumChords();
    // One memo for the piece as set, one for the piece as played under a trainer: they would only push each other out.
    return memo(bpm === core.tempo() ? "strum progression" : "strum progression, trained", [c, preset, bpm, core.instrument()], () => {
      if (c.error !== null) return { recipe: null, made: { ok: false as const, reason: "no-such-progression", message: c.error } };
      const recipe = progressionRecipe(c.key, c.chords, c.picks, { patternId: preset.id, bpm }, core.instrument());
      return { recipe, made: progressionPiece(recipe, c.title) };
    });
  };

  /** What the screen shows of the progression: the chords, and the reason it cannot be played when it cannot. */
  function progressionState(): NonNullable<PracticeState["strumming"]["progression"]> {
    const c = strumChords();
    const made = strumProgression().made;
    const key = strumOwnKey;
    const presets = memo("strum presets", [key], () => PROGRESSION_PRESETS.filter((p) => resolvePreset(p, key).ok).map((p) => ({ value: p.id, label: p.name })));
    return memo("strum progression state", [c, presets, made.ok ? null : made.message], () => ({
      presetId: strumProgressionId,
      presets,
      key: keyChoice(c.key),
      keyLabel: c.keyLabel,
      title: c.title,
      chords: c.shown,
      error: made.ok ? null : made.message,
    }));
  }

  /** Bars played since the start, counting what has sounded of the round now. 0 before the first bar. */
  function strumBars(now: number): number {
    if (strumming === undefined) return 0;
    const barSeconds = strumming.loopSeconds / strumming.bars;
    return strumming.bars0 + Math.max(0, now - strumming.at0) / barSeconds;
  }

  /** The speed the trainer asks for now, for a piece made at `ref`. */
  const strumSpeed = (pace: Pace, bars: number): number => Math.max(MIN_SPEED, pace.speedAt(bars));

  /**
   * Starts the preview, or carries on at the same place in a changed pattern. `fresh` starts at the beginning
   * instead: it is another piece, and it begins with the count-in of the app, if there is one. The speed trainer and
   * the tempo move the speed of the same piece, or the piece when the fastest tempo of the run has moved.
   */
  function strum(fresh = false): Outcome {
    const progression = strumWhat === "progression";
    const a = audio();
    const now = a.clock.now();
    const carried = strumming !== undefined && !fresh;
    const barsNow = carried ? strumBars(now) : 0;
    const pace = paceOf(core.tempo());
    const made = progression ? strumProgression(pace.ref).made : round(pace.ref);
    if (!made.ok) {
      stopStrum();
      return refuse(made.reason, made.message);
    }
    strumScheduler ??= createScheduler({
      now: a.clock.now,
      setInterval: a.setInterval,
      clearInterval: a.clearInterval,
      isHidden: a.isHidden,
      ...(a.onVisibilityChange === undefined ? {} : { onVisibilityChange: a.onVisibilityChange }),
      sink: a.sink,
      onTick() {
        paceStrum();
        refreshBeat();
      },
    });
    const { timeline } = made.value;
    const speed = strumSpeed(pace, barsNow);
    const seconds = ticksToSeconds(timeline.tempo, timeline.endTick);
    const loopSeconds = seconds / speed;
    const bars = Math.max(1, timeline.bars.length);
    const done = carried && strumming !== undefined ? (((now - strumming.origin) / strumming.loopSeconds) % 1 + 1) % 1 : 0;
    const from = done * loopSeconds;
    const barSeconds = (ticksToSeconds(timeline.tempo, timeline.bars[0]?.endTick ?? 0) - ticksToSeconds(timeline.tempo, timeline.bars[0]?.startTick ?? 0)) / speed;
    // The app's count-in is a bar or two of clicks before the first round, and nothing but clicks.
    const countIn = fresh ? core.settings().countIn : 0;
    const lead = countIn * barSeconds;
    const origin = carried ? now - from : now + START_LEAD_SECONDS + lead;
    const strums = new Map(timeline.events.flatMap((e) => (e.strum === undefined ? [] : [[e.id, e.strum.index] as const])));
    const cut = strumming === undefined ? "none" : "unstarted";
    const starts = progression ? chordStarts(timeline.bars, strumChords().chords.map((c) => c.bars)) : null;
    // The bars are counted on from here: from now when the round carries on, from its first bar when it is new.
    strumming = { piece: made.value, origin, loopSeconds, speed, bars, starts, bars0: barsNow, at0: carried ? now : origin };
    strumScheduler.start(
      {
        sources: {
          timeline,
          loop: { a: 0, b: timeline.endTick },
          speed,
          ...(lead > 0 ? { metronome: { ...resolveMetronome({ bpm: pace.ref, beatsPerBar: 4, subdivision: 1, swing: 50 }), countInBars: countIn } } : {}),
        },
        origin,
        from: lead > 0 ? -lead : from,
        strumIndexOf: (id) => strums.get(id),
        // Only the count-in clicks: the strumming has no click of its own.
        ...(lead > 0 ? { filter: (e) => e.voice !== "click" || e.time < 0 } : {}),
      },
      cut,
    );
    return OK;
  }

  /** The trainer moves the tempo of a strumming that sounds, a step at a time. */
  function paceStrum(): void {
    if (strumming === undefined || config().trainer === undefined) return;
    const pace = paceOf(core.tempo());
    const speed = strumSpeed(pace, strumBars(audio().clock.now()));
    if (Math.abs(speed - strumming.speed) > 1e-6) strum();
  }

  function stopStrum(): void {
    if (strumming === undefined) return;
    strumming = undefined;
    strumScheduler?.stop("all");
  }

  /** The tempo in force for the strumming that sounds: the trainer's step, the tempo when there is none. */
  function strumTempo(): number {
    if (strumming === undefined) return core.tempo();
    const pace = paceOf(core.tempo());
    return pace.at(strumBars(audio().clock.now()));
  }

  /** The slot of the pattern and the chord of the progression that sound now, each null when none does. */
  function strumPlace(): { slot: number | null; chord: number | null } {
    if (strumming === undefined) return { slot: null, chord: null };
    const { clock } = audio();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs) - strumming.origin;
    if (t < 0) return { slot: null, chord: null };
    // The round is one run of the piece at speed 1, stretched or squeezed to `loopSeconds`.
    const tick = secondsToTicks(strumming.piece.timeline.tempo, (t % strumming.loopSeconds) * strumming.speed);
    const { starts } = strumming;
    if (starts === null) return { slot: strumGridVM(patternOf(preset), tick).current, chord: null };
    // The chord is the last one that has started; the pattern begins again with each.
    let chord = 0;
    while (chord + 1 < starts.length && (starts[chord + 1] ?? Infinity) <= tick) chord++;
    return { slot: strumGridVM(patternOf(preset), tick - (starts[chord] ?? 0)).current, chord };
  }

  function silence(): void {
    stopStrum();
    stopDeck();
    stopMetronome();
  }

  // -------------------------------------------------------------------------
  // Playing the exercise

  /**
   * The exercise that sounds, on a transport of its own: the runtime the player uses, over the piece of the exercise,
   * looping, with its click. Like the strumming it is made at the fastest tempo of the run and played at a speed of it.
   */
  interface Deck {
    runtime: Runtime;
    unsubscribe(): void;
    /** The piece it plays, made at `ref`. */
    piece: PreparedPiece;
    /** What it was made from, the tempo apart. */
    key: string;
    /** The tempo its piece was made at, bpm. */
    ref: number;
    bars: number;
    /** Rounds completed, and the tick last seen: time running back is a round done. */
    loops: number;
    last: number;
    speed: number;
    /** The tempo in force, bpm. */
    tempo: number;
  }
  let deck: Deck | undefined;
  const frames = createEmitter();
  const frameMemo = createMemo();
  const stable = createStableVMs();
  /** Goes up whenever the picture jumps instead of moving on: a new run, and each return to the first bar. */
  let cut = 0;

  function stopDeck(): void {
    if (deck === undefined) return;
    deck.unsubscribe();
    deck.runtime.dispose();
    deck = undefined;
    frames.emit();
  }

  const barsOf = (d: Deck): number => d.loops * d.bars + Math.max(0, d.runtime.getSnapshot().position.bar);

  /**
   * Starts the exercise from its first bar, after the count-in of the app. `carry` starts it where it was instead, with
   * `bars` bars played, for a piece that is made again because the fastest tempo of the run has moved.
   */
  function startExercise(carry?: { tick: number; bars: number }): Outcome {
    const made = currentExercise();
    if ("error" in made) return refuse(made.error.reason, made.error.message);
    const bpm = core.tempo();
    const pace = paceOf(bpm);
    let piece = made.piece;
    if (pace.ref !== bpm) {
      const again = exercisePiece({ ...made.recipe, bpm: pace.ref });
      if (!again.ok) return refuse(again.reason, again.message);
      piece = again.value;
    }
    stopDeck();
    const settings = core.settings();
    const bars = Math.max(1, piece.timeline.bars.length);
    const bars0 = carry?.bars ?? 0;
    const tempo = pace.at(bars0);
    const speed = Math.max(MIN_SPEED, tempo / pace.ref);
    const runtime = createRuntime(audio(), piece, {
      mode: "metric",
      countIn: carry === undefined ? settings.countIn : 0,
      lookahead: settings.lookahead,
      camera: settings.camera,
      latencyOffsetMs: settings.latencyMs,
      speed,
      clicks: true,
    });
    runtime.setLoop({ fromBar: 0, toBar: bars - 1 });
    if (carry !== undefined) runtime.seek({ kind: "tick", tick: carry.tick });
    const d: Deck = { runtime, unsubscribe: () => undefined, piece, key: exerciseKey(made.recipe), ref: pace.ref, bars, loops: Math.floor(bars0 / bars), last: Number.NEGATIVE_INFINITY, speed, tempo };
    deck = d;
    cut++;
    d.unsubscribe = runtime.subscribe(() => onDeck(d));
    runtime.play();
    frames.emit();
    return OK;
  }

  function onDeck(d: Deck): void {
    if (deck !== d) return;
    const { tick } = d.runtime.getSnapshot().position;
    // Time runs back only when the loop returns, and the picture jumps to the first bar.
    if (tick < d.last) {
      d.loops++;
      cut++;
    }
    d.last = tick;
    if (config().trainer !== undefined) tuneDeck(d);
    frames.emit();
  }

  /** Brings the speed to what the tempo and the trainer ask for; the piece is made again where it must be faster or slower than the transport goes. */
  function tuneDeck(d: Deck): void {
    const bars = barsOf(d);
    const tempo = paceOf(core.tempo()).at(bars);
    if (tempo > d.ref || tempo < d.ref * MIN_SPEED - 1e-9) {
      const { tick } = d.runtime.getSnapshot().position;
        const r = startExercise({ tick: Math.max(0, tick), bars });
      if (!r.ok) stopDeck();
      view.refresh();
      return;
    }
    const speed = tempo / d.ref;
    if (Math.abs(speed - d.speed) > 1e-6) {
      d.speed = speed;
      d.runtime.setSpeed(speed);
    }
    if (tempo !== d.tempo) {
      d.tempo = tempo;
      refreshBeat();
    }
  }

  /** What the exercise is made from, the tempo apart: the tempo only moves its speed. */
  const exerciseKey = (recipe: ExerciseRecipe): string => JSON.stringify({ ...recipe, bpm: 0 });

  /** The exercise changed under one that sounds: it starts again from its first bar, with no count-in. One that cannot be made any more stops. */
  function restartExercise(): void {
    if (deck === undefined) return;
    const made = currentExercise();
    if (!("error" in made) && exerciseKey(made.recipe) === deck.key) return;
    if ("error" in made || !startExercise({ tick: 0, bars: 0 }).ok) stopDeck();
    view.refresh();
  }

  /**
   * The exercise as a picture: as it sounds while it plays, else as it opens, the first bars with nothing sounding.
   * At rest it is worked out from the piece alone, with no runtime, so nothing of the audio is started to draw it.
   */
  function exerciseFrame(): PlayFrame | null {
    const settings = core.settings();
    const upright = core.upright();
    const world = (piece: PreparedPiece, nowMs: number | undefined): Parameters<typeof pictureOf>[1] => ({
      timeline: piece.timeline,
      key: piece.key,
      stable,
      memo: frameMemo,
      look: { depiction: settings.depiction, labels: settings.labels, colorBy: colorByIn(settings.colorBy, fingersOf(piece).fingersKnown) },
      orientation: upright ? "vertical" : settings.orientation,
      handedness: settings.handedness,
      cut,
      nowMs,
    });
    // Before the first note and at rest nothing sounds: the picture of a moment just before it, where it is next.
    const before = (piece: PreparedPiece): FretboardFrame =>
      frameMemo("before", [piece, settings.lookahead], () => frameAt(piece.timeline, piece.track, piece.resolved, -1, { lookahead: settings.lookahead }));
    if (deck !== undefined) {
      const d = deck;
      const s = d.runtime.getSnapshot();
      return frameMemo("playing", [d, s, settings, upright, cut], () =>
        pictureOf(
          { frame: s.position.inCountIn ? before(d.piece) : s.frame, camera: s.camera, position: s.position, loop: s.transport.loop, playing: s.playing },
          world(d.piece, s.playing ? core.deps.clock.perfNow() : undefined),
        ),
      );
    }
    const made = currentExercise();
    if ("error" in made) return null;
    return frameMemo("rest", [made.piece, settings, upright], () => {
      const shown = {
        frame: before(made.piece),
        camera: viewportFor(made.piece.timeline, 0, settings.camera),
        position: { tick: 0, bar: 0, beat: 1, inCountIn: false },
        loop: undefined,
        playing: false,
      };
      return pictureOf(shown, world(made.piece, undefined));
    });
  }

  // -------------------------------------------------------------------------
  // What moves with the clicks

  let beat: PracticeBeat | undefined;

  function readBeat(): PracticeBeat {
    const cfg = config();
    const { click, bar, elapsedSeconds } = metronome.place();
    const place = strumPlace();
    const index = click === null ? null : (click.beat - 1) * cfg.subdivision + click.sub;
    return {
      metronome: memo("metronome", [cfg, index, bar], () => metronomeVM(cfg, click)),
      click: index,
      bar,
      elapsedSeconds,
      strumSlot: place.slot,
      strumChord: place.chord,
      tempo: strumming !== undefined ? strumTempo() : deck !== undefined ? deck.tempo : core.tempo(),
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

  /** The root of the drill's own lens, as the form says it: a chord's root, or else the key note. */
  function rootOfDrill(): PracticeState["exercise"]["root"] {
    const { choice: c, key } = drill.current();
    const note = c.type !== "scale" && c.type !== "intervals" && c.root !== undefined ? c.root : key.tonic;
    return { note, label: noteText(note), notes: TONICS };
  }

  const recipeOf = (): ExerciseRecipe | Extract<Outcome, { ok: false }> => {
    const l = drill.exerciseLens();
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
    const l = drill.exerciseLens();
    return memo("exercise", [l.ok ? drill.lens() : null, drill.current().choice, drill.current().key, exercise, core.tempo(), core.instrument()], () => {
      const lensTitle = drill.title();
      const none = { lensTitle, root: rootOfDrill(), choice: exercise, summary: null, preview: null };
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
        state: { lensTitle, root: rootOfDrill(), choice: exercise, summary, preview: { ribbon: tabRibbonVM(timeline, { startTick: 0, endTick, tick: 0 }), span: { startTick: 0, endTick } }, error: null },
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
    const progression = strumWhat === "progression" ? progressionState() : null;
    const titles = deps.titles();
    return {
      playing: metronome.running ? "metronome" : strumming !== undefined ? "strumming" : deck !== undefined ? "exercises" : null,
      message: message ?? core.borrowedNote(),
      messageField,
      startFocus,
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
      strumming: memo("strumming", [preset, patterns, grid, strumChord, chord, sounding, strumWhat, progression], () => ({
        patternId: preset.id,
        patterns,
        grid,
        chordName: chordText(strumChord),
        chord,
        sounding,
        what: strumWhat,
        progression,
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
  function restrum(fresh = false): void {
    if (strumming !== undefined) strum(fresh);
    refreshBeat();
  }

  const appState = (lens: AppState["lens"]): AppState => {
    const { tuning, capo } = core.settings();
    return { screen: "practice", key: lens.key, tuning, capo, lens, exercise, strumPattern: preset.text, bpm: core.tempo() };
  };

  const commands: PracticeCommands = {
    setStrumKey(tonic, mode) {
      strumOwnKey = { tonic, mode };
      keptStrum.write(JSON.stringify({ key: strumOwnKey }));
      view.refresh();
    },
    setExerciseRoot(root) {
      const { choice, key } = drill.current();
      if (choice.type === "scale" || choice.type === "intervals") drill.commands.setKey(root, key.mode);
      else drill.commands.setLens({ ...choice, root });
    },
    showInExplore() {
      // The view as the drill has it, whether or not an exercise can be made of it: that is what going back to look at it is for.
      const lens = drill.lens();
      if (lens === null) return refused("nothing-to-show", "There is no view to show.");
      explorer.showLens(lens);
      core.deps.navigate("explore");
      return OK;
    },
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
    start(tool) {
      deps.silencePlayer();
      wake();
      if (tool === "strumming") {
        stopMetronome();
        stopDeck();
        const r = strum(true);
        if (!r.ok) return refused(r.reason, r.message);
        done();
        refreshBeat();
        return OK;
      }
      if (tool === "exercises") {
        stopMetronome();
        stopStrum();
        const r = startExercise();
        if (!r.ok) return refused(r.reason, r.message);
        done();
        refreshBeat();
        return OK;
      }
      stopStrum();
      stopDeck();
      metronome.start(config());
      wasRunning = true;
      view.refresh();
      refreshBeat();
      return OK;
    },
    stop() {
      silence();
    },
    startFocused() {
      if (!startFocus) return;
      startFocus = false;
      view.refresh();
    },
    setExercise(patch) {
      exercise = { ...exercise, ...patch };
      restartExercise();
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
    setStrumWhat(what) {
      if (what === strumWhat) return;
      strumWhat = what;
      restrum(true);
      done();
    },
    setStrumProgression(id) {
      if (!PROGRESSION_PRESETS.some((p) => p.id === id)) return refused("no-such-progression", "That progression does not exist.");
      strumProgressionId = id;
      restrum(true);
      return done();
    },
    saveStrumProgression(name) {
      if (strumWhat !== "progression") return refused("no-progression", "Choose a progression to strum first.");
      const { recipe, made } = strumProgression();
      if (recipe === null || !made.ok) return refused(made.ok ? "no-progression" : made.reason, made.ok ? "Choose a progression to strum first." : made.message);
      const title = name?.trim() || strumChords().title;
      deps.add({ kind: "progression", id: core.deps.newId(), title, addedOn: core.today(), recipe });
      core.showToast(`Saved ${title}`);
      return done();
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
      if (strumWhat === "progression") {
        const { made } = strumProgression();
        if (!made.ok) return refused(made.reason, made.message);
        silence();
        deps.play({ itemId: null, kind: "progression", title: strumChords().title, artist: null, piece: made.value, song: null });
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
      if (!(minutes > 0) || minutes > DAY_MINUTES) return refused("no-minutes", "Say how many minutes you practiced.", "minutes");
      if (what === "") return refused("no-focus", "Say what you practiced.", "focus");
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
      const lens = drill.lens();
      if (lens === null) return refused("no-scale", "The intervals in Explore cannot go in a link. Choose another view there first.");
      const r = await copyLink(core, "practice", appState(lens));
      message = r.ok ? null : r.message;
      messageField = null;
      view.refresh();
      return r;
    },
    openLink(code) {
      const own = drill.current().key;
      const lens = drill.lens() ?? { key: own, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false };
      const r = readLink(core, code, appState(lens));
      if (!r.ok) return refused(r.reason, r.message);
      const { state } = r;
      drill.showLens(state.lens);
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

  let last = { tempo: core.tempo(), instrument: core.instrument(), key: strumOwnKey };
  core.onChange(() => {
    const now = { tempo: core.tempo(), instrument: core.instrument(), key: strumOwnKey };
    if (!sameFields(last, now)) {
      const tempoMoved = now.tempo !== last.tempo;
      const instrumentMoved = now.instrument !== last.instrument;
      if (tempoMoved) metronome.update(config());
      // Another key is another progression, which starts from its first chord; for the one chord the key does not matter.
      const keyMoved = now.key !== last.key && strumWhat === "progression";
      last = now;
      if (keyMoved || tempoMoved || instrumentMoved) restrum(keyMoved);
      // The exercise is made again for another instrument; for another tempo only its speed moves.
      if (instrumentMoved) restartExercise();
      if (tempoMoved && deck !== undefined) tuneDeck(deck);
    }
    view.refresh();
  });
  drill.onStale(() => {
    restartExercise();
    view.refresh();
  });
  // Practice this in Explore: the exercise is ready, and Start is where the focus goes.
  explorer.onSent(() => {
    const r = explorer.exerciseLens();
    if (r.ok) drill.showLens(r.lens);
    startFocus = true;
    view.refresh();
  });

  return {
    ...view,
    beat: { get: currentBeat, subscribe: beats.subscribe },
    frame: {
      get: exerciseFrame,
      // What it shows changes with the frames while it plays, and with the exercise, which is what the state is told of.
      subscribe(listener) {
        const stopFrames = frames.subscribe(listener);
        const stopState = view.subscribe(listener);
        return () => {
          stopFrames();
          stopState();
        };
      },
    },
    silence,
    dispose() {
      silence();
      metronome.dispose();
      strumScheduler?.dispose();
    },
  };
}
