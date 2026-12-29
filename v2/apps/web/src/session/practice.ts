/** Practice: the metronome, exercises over the view on the neck, strumming patterns and the log. */

import type { AppState, ChordSymbol, ClickLevel, ColorBy, FretboardFrame, ExerciseSettings, IsoDate, Key, Lens, MetronomeConfig, MetronomeInput, NoteName, PracticeLog, ScaleId, SpeedTrainer, SilentBars, Subdivision, FretWindow } from "@gt/contracts";
import { positions } from "@gt/fretboard";
import { resolveMetronome, tempoFromTaps, trainerTempo } from "@gt/generators";
import { frameAt, viewportFor } from "@gt/lens";
import { PROFILE_LIMITS, decodeState, encodeState } from "@gt/persistence";
import { addSession, emptyItemStats, streak } from "@gt/practice";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { PROGRESSION_PRESETS, SCALES, resolvePreset } from "@gt/theory";
import { chordDiagramVM, exerciseVM, metronomeVM, neckVM, practiceLogVM, progressionVM, strumGridVM, tabRibbonVM } from "@gt/viewmodels";
import { visualAudioTime } from "../audio";
import { START_LEAD_SECONDS, createRuntime, createScheduler, type Runtime } from "../transport";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_EXERCISE } from "./defaults";
import { drillMade, drillTitle, withNextKey, type Drilled } from "./drill";
import { ALL_BOXES, type Explorer } from "./explore";
import { FIRST_KEY, keyChoice, readJson, readKey, readNote } from "./keys";
import type { PreparedPiece } from "./host/protocol";
import { copyLink, readLink } from "./link";
import { PRESETS, barBeats, changesPiece, easiestVoicing, exerciseInput, exercisePiece, patternOf, progressionPiece, progressionRecipe, strumPiece, voiceChords, type Made, type VoicedChord } from "./make";
import { chordCount } from "../import/sheet";
import { songChords, songState, type SheetSong } from "./song";
import { createMetronome } from "./metronome";
import { LEAST_CHANGES, counted, withTaps, type SongTiming } from "./timing";
import { presetLabel } from "./progression";
import { FIRST_SHAPES, NECK_AREAS, isFirst, readShapes, sameStrings, shapesFor, stringSets, triadOf, type ChordShapes } from "./shapes";
import { ARPEGGIOS, QUALITIES, TONICS, chordOf, chordText, noteText } from "./music";
import type { Loaded } from "./play";
import { createEmitter, createMemo, createView, sameFields } from "./store";
import { createStableVMs } from "./host/stableVMs";
import { colorByIn, fingersOf, pictureOf } from "./picture";
import { MAX_ENTRIES, MAX_REMEMBERED, longestStreak, readDrills, readEntries, withoutMinutes, type LoggedEntry, type RememberedDrill } from "./storage/drills";
import type { DrillRecipe, ExerciseRecipe, MadeItem, ProgressionRecipe } from "./storage/types";
import { drillThingOf } from "./storage/validate";
import { typed, typedFocus } from "./typed";
import type {
  DrillBars,
  DrillKind,
  DrillOrder,
  DrillState,
  DrillSystem,
  DrillThing,
  HistoryEntry,
  KeysState,
  Option,
  Outcome,
  PlayFrame,
  PracticeBeat,
  PracticeCommands,
  PracticeFacade,
  PracticeState,
  RecentDrill,
  SongSheetState,
  StrumChordState,
} from "./types";

/** The tempo a first drill opens at (J71): eighth notes at 80 are a kind first drill. */
export const FIRST_TEMPO = 80;
/** How long a drill must sound before the app writes it into the history. */
const LOGGED_AFTER_SECONDS = 60;
/** The drills that "Pick up again" lists. */
const RECENT_SHOWN = 5;
/** The history the page is given. */
const HISTORY_SHOWN = 100;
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

/** Two taps closer than this are one, in milliseconds. */
const BOUNCE_MS = 90;
/** What a song is called among the progressions to choose, and its drill among the drills: this before its id. */
const SONG = "song:";
const songDrill = (id: string): string => `strum:${SONG}${id}`;

/** What the log's split of time per focus calls each kind of drill. */
const FOCUS: Readonly<Record<DrillKind, string>> = { scale: "Scales", strumming: "Strumming", keys: "Through the keys", click: "Click" };

/** The minutes of one drill sounding, for the history, until it stops. */
interface Run {
  /** The drill's id, and its name. */
  drill: string;
  title: string;
  focus: string;
  /** When it started, ms on the performance clock. */
  at: number;
  /** The tempo it started at, bpm. */
  from: number;
  /** Minutes counted into the log so far, and the tempo the entry was last given as its end. */
  counted: number;
  lastTo: number | null;
  /** The day the first minutes were counted on: the rest go there too. */
  date: IsoDate | null;
  /** The entry of the history the minutes go into, once there is one. */
  entry: string | null;
}

const SCALE_OPTIONS: readonly Option<ScaleId>[] = (Object.values(SCALES) as { id: ScaleId; name: string }[]).map((s) => ({ value: s.id, label: s.name }));
const KEYS_SYSTEMS: readonly Option<DrillSystem>[] = [
  { value: "box", label: "Five boxes" },
  { value: "3nps", label: "Three notes a string" },
  { value: "caged", label: "CAGED shapes" },
];
const ORDERS: readonly DrillOrder[] = ["fourths", "fifths", "half-steps"];
const BARS: readonly DrillBars[] = [1, 2, 4];
/** The notes of a scale or an arpeggio are spelled in a minor key when the third is a minor one. */
const minorThird = (thing: DrillThing): boolean =>
  thing.kind === "scale" ? Object.hasOwn(SCALES, thing.scale) && SCALES[thing.scale].intervals[2] === 3 : thing.kind === "chord" || thing.kind === "arpeggio" ? /^m(?!aj)/.test(thing.quality) || thing.quality === "dim" : false;

export interface PracticeDeps {
  /** The view of the neck on the page. The drill of a scale, a chord or an arpeggio is made from it. */
  explorer: Explorer;
  /** Loads a piece into the player and shows it. */
  play(loaded: Loaded): void;
  /** Pauses the player. */
  silencePlayer(): void;
  /** Adds an exercise to the library. */
  add(item: MadeItem): void;
  /** Titles of the library items by id. */
  titles(): ReadonlyMap<string, string>;
  /** A song of the library that has a chord sheet; `null` when there is none, `undefined` while the library is still being read. */
  song(id: string): SheetSong | null | undefined;
  /** Keeps how long the chords of a song last; `null` forgets it. */
  setTiming(id: string, timing: SongTiming | null): void;
}

export interface Practice extends PracticeFacade {
  refresh(): void;
  /** Puts a song of the library up as the progression, from its first chord. */
  openSong(id: string): Outcome;
  /** A song was taken out of the library. */
  songGone(id: string): void;
  /** Whether a drill sounds. */
  sounds(): boolean;
  /** Stops the metronome and the strum preview. */
  silence(): void;
  dispose(): void;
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

/** The same for chords that last their own number of beats, the first after `lead` beats. */
function beatStarts(beats: readonly number[], lead: number): number[] {
  let at = lead;
  return beats.map((n) => {
    const start = at * 960;
    at += n;
    return start;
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
  /** The view of the neck on the page: the drill of a scale, a chord or an arpeggio is made from it. */
  const drill = deps.explorer;
  const keptStrum = core.kept("practice-strumming");
  const memo = createMemo();
  const beats = createEmitter();
  let message: string | null = null;
  let messageField: string | null = null;
  let metronomeInput: MetronomeInput = { beatsPerBar: 4, subdivision: 1, swing: 50 };
  let taps: number[] = [];
  let exercise: ExerciseSettings = DEFAULT_EXERCISE;
  /** Blues boxes: the drill runs through all of them, whichever is on view. */
  let connect = false;
  let preset = PRESETS[0] as (typeof PRESETS)[number];
  let strumChord: ChordSymbol = { root: { letter: "E", accidental: 0 }, quality: "m" };
  let strumWhat: "chord" | "progression" = "chord";
  let strumProgressionId = PROGRESSION_PRESETS[0]?.id ?? "";
  /** The song that is strummed in place of a preset, by its id in the library, and the last one that was: it stays among the choices. */
  let strumSong: string | null = null;
  let lastSong: string | null = null;
  /** The chord of the progression it starts from, by index. Another progression starts from its first again. */
  let strumFrom = 0;
  /** The taps of a song's chords along with the recording: when each began, the first of them the chord at `from`. */
  let tapping: { readonly song: string; readonly from: number; readonly times: readonly number[] } | null = null;
  /** The key of the strummed progression: Practice's own, kept on the device. */
  let strumOwnKey: Key = readKey((readJson(keptStrum.read()) as { key?: unknown } | undefined)?.key) ?? FIRST_KEY;
  /** How its chords are played: open chords until the player chooses. */
  let strumShapes: ChordShapes = readShapes((readJson(keptStrum.read()) as { shapes?: unknown } | undefined)?.shapes) ?? FIRST_SHAPES;
  const keepStrum = (): void => keptStrum.write(JSON.stringify({ key: strumOwnKey, shapes: strumShapes }));
  /** What the drills keep of themselves, and the entries the app wrote into the history, both on the device. */
  const keptDrills = core.kept("practice-drills");
  const keptLog = core.kept("practice-log");
  /** The drill on the page. */
  let kind: DrillKind = "scale";
  /** The click that goes with a scale or the keys. */
  let clickOn = true;
  /** What the drill through the keys moves: its own choices, which no other screen reads. */
  let keysChoice: KeysState["choice"] = {
    thing: { kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-1" },
    order: "fourths",
    bars: 2,
    start: { letter: "A", accidental: 0 },
  };
  let remembered: RememberedDrill[] = [];
  /** Counts up with each use of a drill, so that the most recent has the biggest. */
  let uses = 0;
  let entries: LoggedEntry[] = readEntries(readJson(keptLog.read()));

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

  const metronome = createMetronome({
    audio,
    latencyMs: () => core.settings().latencyMs,
    onTick() {
      // Stopped by its own timer: the drill is over.
      if (sounding.at === "click" && !metronome.running) end();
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

  // -------------------------------------------------------------------------
  // The strum preview

  /**
   * What sounds of the strumming. `starts` is the tick each chord of the piece starts at, `null` for the one chord.
   * The piece is made at the fastest tempo of the run and played at `speed` of it, so `loopSeconds` is one round as it
   * sounds. `bars0` bars had been played at `at0` (context time): the bars since are counted on from there.
   */
  interface Strumming {
    piece: PreparedPiece;
    origin: number;
    loopSeconds: number;
    speed: number;
    bars: number;
    starts: readonly number[] | null;
    /** Whether the pattern runs on over the bars, whatever the chords do, instead of beginning again with each. */
    through: boolean;
    /** Index of the chord the piece begins with: the piece is the progression, gone round to where it starts from. */
    first: number;
    bars0: number;
    at0: number;
  }
  let strumScheduler: ReturnType<typeof createScheduler> | undefined;

  /** One round of the pattern, for the preview, made at `bpm`. */
  const round = (bpm: number): Made =>
    memo("round", [preset, strumChord, core.instrument(), bpm], () => strumPiece(preset, strumChord, core.instrument(), bpm, 1));

  /** The chords of the progression in the key, with what is shown of each. Nothing here depends on the tempo or the pattern. */
  interface StrumChords {
    song: SongSheetState | null;
    /** The beats each chord of a tapped song lasts, 0 for a bar, and its exact tempo. */
    timing: SongTiming | null;
    key: Key;
    chords: { chord: ChordSymbol; bars: number }[];
    picks: readonly VoicedChord[];
    shown: StrumChordState[];
    keyLabel: string;
    title: string;
    /** What is wrong with the preset in this key, in words. */
    error: string | null;
  }

  /** The choice as this instrument can have it: strings it does not have give way to its first group. */
  const shapesNow = (): ChordShapes => {
    const sets = stringSets(core.instrument());
    const has = sets.some((s) => sameStrings(s.value, strumShapes.strings));
    return has || sets[0] === undefined ? strumShapes : { ...strumShapes, strings: sets[0].value };
  };

  /** The song that is strummed; `null` when it is a preset, and when the song is not in the library. */
  const songNow = (): SheetSong | null => (strumSong === null ? null : (deps.song(strumSong) ?? null));

  /** The shapes of these chords as they are to be played, one for each. */
  const picksFor = (chords: readonly ChordSymbol[]): readonly VoicedChord[] =>
    isFirst(strumShapes, chords)
      ? // The first shape of each chord is the open one where there is one, and otherwise the lowest on the neck.
        voiceChords(core.instrument(), chords.map((chord) => ({ chord, voicing: 0 })))
      : shapesFor(core.instrument(), chords, shapesNow());

  /** What the screen shows of the chords: the name, the step in the key, the shape, and what is played for it when that is another chord. */
  function shownOf(key: Key, chords: StrumChords["chords"], picks: readonly VoicedChord[], written?: readonly { name: string; instead: string | null }[]): { shown: StrumChordState[]; keyLabel: string } {
    const vm = progressionVM(key, chords.map((c) => ({ chord: c.chord, beats: c.bars })), null);
    const diagrams = new Map<VoicedChord["options"][number], StrumChordState["diagram"]>();
    const shown = vm.chords.map((c, i) => {
      const v = picks[i];
      const voicing = v?.options[v.pick];
      if (v !== undefined && voicing !== undefined && !diagrams.has(voicing)) diagrams.set(voicing, chordDiagramVM(v.chord, voicing));
      const triad = strumShapes.as === "triads" && v !== undefined ? triadOf(v.chord) : null;
      const played = triad === null || chordText(triad) === c.name ? (written?.[i]?.instead ?? null) : chordText(triad);
      return { name: written?.[i]?.name ?? c.name, numeral: c.numeral, triad: played, bars: chords[i]?.bars ?? 1, beats: null, diagram: voicing === undefined ? null : (diagrams.get(voicing) ?? null) };
    });
    return { shown, keyLabel: vm.keyLabel };
  }

  /** The chords of a song, a bar for each: a sheet says which chord comes on which word, and nothing of how long it lasts. */
  const chordsOfSong = (song: SheetSong): StrumChords =>
    memo("song chords", [song.sheet, song.title, song.artist, song.timing, strumShapes, core.instrument()], () => {
      const { chords: written, key } = songChords(song.sheet, core.instrument());
      const chords = written.map(({ chord }) => ({ chord, bars: 1 }));
      const picks = picksFor(chords.map((c) => c.chord));
      return { song: songState(song), timing: song.timing, key, chords, picks, ...shownOf(key, chords, picks, written), title: song.title, error: null };
    });

  const strumChords = (): StrumChords => {
    const song = songNow();
    return song === null ? chordsOfPreset() : chordsOfSong(song);
  };

  const chordsOfPreset = (): StrumChords =>
    memo("strum chords", [strumProgressionId, strumOwnKey, strumShapes, core.instrument()], () => {
      const key = strumOwnKey;
      const found = PROGRESSION_PRESETS.find((p) => p.id === strumProgressionId);
      const resolved = found === undefined ? undefined : resolvePreset(found, key);
      if (found === undefined || resolved === undefined || !resolved.ok) {
        const label = progressionVM(key, [], null).keyLabel;
        return { song: null, timing: null, key, chords: [], picks: [], shown: [], keyLabel: label, title: label, error: "This progression does not exist in this key." };
      }
      const chords = resolved.value.map((chord, i) => ({ chord, bars: found.bars?.[i] ?? 1 }));
      const picks = picksFor(chords.map((c) => c.chord));
      const { shown, keyLabel } = shownOf(key, chords, picks);
      return { song: null, timing: null, key, chords, picks, shown, keyLabel, title: `${presetLabel(found, key)} in ${keyLabel}`, error: null };
    });

  /** The list gone round so that it begins with the item at `first`. */
  const roundFrom = <T>(list: readonly T[], first: number): T[] => [...list.slice(first), ...list.slice(0, first)];

  /** The beats the chords of a tapped song last with the pattern as it is: the untapped ones a bar, and the last one to the end of its bar. `null` for any other progression. */
  const beatsOf = ({ timing }: StrumChords): readonly number[] | null => {
    if (timing === null) return null;
    const bar = barBeats(preset);
    return memo("song beats", [timing, bar], () => {
      const beats = timing.beats.map((n) => n || bar);
      const over = beats.reduce((a, b) => a + b, 0) % bar;
      return over === 0 ? beats : [...beats.slice(0, -1), (beats.at(-1) ?? 0) + bar - over];
    });
  };

  /** The beats of its bar that are over when the chord at `first` begins: 0 where it begins the bar. */
  const intoBar = (beats: readonly number[], first: number): number => beats.slice(0, first).reduce((a, b) => a + b, 0) % barBeats(preset);

  /** The progression as one piece, strummed in the pattern at `bpm`, the way the builder of the Library makes it; `first` is the chord it begins with when it is played from there. */
  const strumProgression = (bpm: number = core.tempo(), first = 0): { recipe: ProgressionRecipe | null; made: Made } => {
    const c = strumChords();
    // One memo for the piece as set, one for the piece as played under a trainer: they would only push each other out.
    return memo(bpm === core.tempo() && first === 0 ? "strum progression" : "strum progression, as played", [c, preset, bpm, first, core.instrument()], () => {
      if (c.error !== null) return { recipe: null, made: { ok: false as const, reason: "no-such-progression", message: c.error } };
      const beats = beatsOf(c);
      if (beats !== null && c.timing !== null) {
        const chords = roundFrom(c.picks.map((pick, i) => ({ pick, beats: beats[i] ?? 1 })), first);
        // The tempo that is shown is a whole number; at the song's own, the song goes as fast as the recording to the hundredth.
        const exact = (bpm * c.timing.bpm) / Math.round(c.timing.bpm);
        return { recipe: null, made: changesPiece(c.key, chords, { preset, bpm: exact, lead: intoBar(beats, first) }, core.instrument(), c.title) };
      }
      const recipe = progressionRecipe(c.key, roundFrom(c.chords, first), roundFrom(c.picks, first), { patternId: preset.id, bpm }, core.instrument(), !isFirst(strumShapes, c.chords.map((x) => x.chord)));
      return { recipe, made: progressionPiece(recipe, c.title) };
    });
  };

  /** What the screen shows of the progression: the chords, and the reason it cannot be played when it cannot. */
  function progressionState(): NonNullable<PracticeState["strumming"]["progression"]> {
    const c = strumChords();
    const made = strumProgression().made;
    const key = strumOwnKey;
    const offered = lastSong === null ? null : (deps.song(lastSong) ?? null);
    const presets = memo("strum presets", [key, offered?.id, offered?.title], () => [
      ...(offered === null ? [] : [{ value: `${SONG}${offered.id}`, label: offered.title }]),
      ...PROGRESSION_PRESETS.filter((p) => resolvePreset(p, key).ok).map((p) => ({ value: p.id, label: presetLabel(p, key) })),
    ]);
    const inst = core.instrument();
    const { handedness } = core.settings();
    // As far as the highest part goes and a fret on, and further where a shape does.
    const hiFret = Math.min(inst.frets, Math.max(15, ...c.picks.flatMap((v) => (v.options[v.pick]?.frets ?? []).map((f) => f ?? 0))));
    const neck = memo("strum neck", [inst, handedness, hiFret], () => neckVM({ instrument: inst, viewport: { loFret: 0, hiFret }, orientation: "horizontal", handedness }));
    const shapes = memo("strum shapes", [strumShapes, inst], () => ({ ...shapesNow(), stringSets: stringSets(inst), areas: NECK_AREAS.map(({ value, label }) => ({ value, label })) }));
    const beats = beatsOf(c);
    const chords = memo("strum chords shown", [c, beats], () => (beats === null ? c.shown : c.shown.map((s, i) => ({ ...s, beats: beats[i] ?? null }))));
    const tapped = memo("tapping", [tapping, chords.length], () => {
      if (tapping === null) return null;
      const next = tapping.from + tapping.times.length;
      return { at: tapping.times.length === 0 ? null : next - 1, next: next < chords.length ? next : null };
    });
    return memo("strum progression state", [c, chords, tapped, presets, strumFrom, shapes, neck, made.ok ? null : made.message], () => ({
      presetId: c.song === null ? strumProgressionId : `${SONG}${c.song.id}`,
      presets,
      song: c.song,
      tapping: tapped,
      key: keyChoice(c.key),
      keyLabel: c.keyLabel,
      title: c.title,
      chords,
      startAt: strumFrom,
      shapes,
      area: NECK_AREAS.find((a) => a.value === shapes.area) ?? { from: 1, to: 5 },
      neck,
      error: made.ok ? null : made.message,
    }));
  }

  /** Bars played since the start, counting what has sounded of the round now. 0 before the first bar. */
  function strumBars(play: Strumming, now: number): number {
    const barSeconds = play.loopSeconds / play.bars;
    return play.bars0 + Math.max(0, now - play.at0) / barSeconds;
  }

  /** The speed the trainer asks for now, for a piece made at `ref`. */
  const strumSpeed = (pace: Pace, bars: number): number => Math.max(MIN_SPEED, pace.speedAt(bars));

  /**
   * The preview from its start, or carried on at the same place from `was` in a changed pattern. `fresh` starts at the
   * beginning instead: it is another piece, and it begins with the count-in of the app, if there is one. The speed
   * trainer and the tempo move the speed of the same piece, or the piece when the fastest tempo of the run has moved.
   * Nothing is heard until `sound` is called.
   */
  function planStrum(was: Strumming | undefined, fresh: boolean): { ok: true; play: Strumming; sound(): void } | Extract<Outcome, { ok: false }> {
    const progression = strumWhat === "progression";
    const a = audio();
    const now = a.clock.now();
    const carried = was !== undefined && !fresh;
    const barsNow = carried ? strumBars(was, now) : 0;
    const pace = paceOf(core.tempo());
    const made = progression ? strumProgression(pace.ref, strumFrom).made : round(pace.ref);
    if (!made.ok) return refuse(made.reason, made.message);
    const { timeline } = made.value;
    const speed = strumSpeed(pace, barsNow);
    const seconds = ticksToSeconds(timeline.tempo, timeline.endTick);
    const loopSeconds = seconds / speed;
    const bars = Math.max(1, timeline.bars.length);
    const done = carried ? (((now - was.origin) / was.loopSeconds) % 1 + 1) % 1 : 0;
    const from = done * loopSeconds;
    const barSeconds = (ticksToSeconds(timeline.tempo, timeline.bars[0]?.endTick ?? 0) - ticksToSeconds(timeline.tempo, timeline.bars[0]?.startTick ?? 0)) / speed;
    const { timing } = strumChords();
    const songBeats = progression && timing !== null ? beatsOf(strumChords()) : null;
    // A chord that begins inside a bar is heard at once; after a count-in, which ends with a bar, the beats before it are left to pass.
    const into = songBeats === null || !fresh || core.settings().countIn > 0 ? 0 : ticksToSeconds(timeline.tempo, intoBar(songBeats, strumFrom) * 960) / speed;
    // The app's count-in is a bar or two of clicks before the first round, and nothing but clicks.
    const countIn = fresh ? core.settings().countIn : 0;
    const lead = countIn * barSeconds;
    const origin = carried ? now - from : now + START_LEAD_SECONDS + lead - into;
    const strums = new Map(timeline.events.flatMap((e) => (e.strum === undefined ? [] : [[e.id, e.strum.index] as const])));
    const cut = was === undefined ? "none" : "unstarted";
    const starts = songBeats !== null ? beatStarts(roundFrom(songBeats, strumFrom), intoBar(songBeats, strumFrom)) : progression ? chordStarts(timeline.bars, roundFrom(strumChords().chords, strumFrom).map((c) => c.bars)) : null;
    // The bars are counted on from here: from now when the round carries on, from its first bar when it is new.
    const play: Strumming = { piece: made.value, origin, loopSeconds, speed, bars, starts, through: songBeats !== null, first: progression ? strumFrom : 0, bars0: barsNow, at0: carried ? now : origin };
    const sound = (): void => {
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
      strumScheduler.start(
        {
          sources: {
            timeline,
            loop: { a: 0, b: timeline.endTick },
            speed,
            ...(lead > 0 || clickOn ? { metronome: { ...resolveMetronome({ bpm: pace.ref, beatsPerBar: 4, subdivision: 1, swing: 50 }), countInBars: countIn } } : {}),
          },
          origin,
          from: lead > 0 ? -lead : from + into,
          strumIndexOf: (id) => strums.get(id),
          // The click comes with the strumming when it is asked for; without it only the count-in is heard.
          ...(lead > 0 && !clickOn ? { filter: (e) => e.voice !== "click" || e.time < 0 } : {}),
        },
        cut,
      );
    };
    return { ok: true, play, sound };
  }

  /** The strumming that sounds goes on, changed. One that cannot be made any more stops. */
  function replayStrum(fresh: boolean): void {
    if (sounding.at !== "strumming") return;
    const next = planStrum(sounding.play, fresh);
    if (!next.ok) {
      end();
      return;
    }
    sounding.play = next.play;
    next.sound();
  }

  /** The trainer moves the tempo of a strumming that sounds, a step at a time. */
  function paceStrum(): void {
    if (sounding.at !== "strumming" || config().trainer === undefined) return;
    const pace = paceOf(core.tempo());
    const speed = strumSpeed(pace, strumBars(sounding.play, audio().clock.now()));
    if (Math.abs(speed - sounding.play.speed) > 1e-6) replayStrum(false);
  }

  /** The tempo in force for the strumming that sounds: the trainer's step, the tempo when there is none. */
  function strumTempo(play: Strumming): number {
    return paceOf(core.tempo()).at(strumBars(play, audio().clock.now()));
  }

  /** The slot of the pattern and the chord of the progression that sound now, each null when none does. */
  function strumPlace(): { slot: number | null; chord: number | null; left: number | null } {
    const none = { slot: null, chord: null, left: null };
    if (sounding.at !== "strumming") return none;
    const { play } = sounding;
    const { clock } = audio();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs) - play.origin;
    if (t < 0) return none;
    // The round is one run of the piece at speed 1, stretched or squeezed to `loopSeconds`.
    const tick = secondsToTicks(play.piece.timeline.tempo, (t % play.loopSeconds) * play.speed);
    const { starts } = play;
    if (starts === null) return { slot: strumGridVM(patternOf(preset), tick).current, chord: null, left: null };
    // The beats before a chord that begins inside a bar.
    if (tick < (starts[0] ?? 0)) return none;
    // The chord is the last one that has started; the pattern begins again with each.
    let chord = 0;
    while (chord + 1 < starts.length && (starts[chord + 1] ?? Infinity) <= tick) chord++;
    return {
      slot: strumGridVM(patternOf(preset), play.through ? tick : tick - (starts[chord] ?? 0)).current,
      chord: (chord + play.first) % starts.length,
      left: play.through ? Math.max(1, Math.ceil(((starts[chord + 1] ?? play.piece.timeline.endTick) - tick) / 960)) : null,
    };
  }

  // -------------------------------------------------------------------------
  // What sounds

  /**
   * The one thing that sounds, if any. Its minutes are counted for the history while it does: they are written in once
   * it has sounded for a minute. A drill that goes on in a changed form keeps its `run`.
   */
  type Sounding =
    | { readonly at: "silent" }
    | { readonly at: "click"; run: Run }
    | { readonly at: "strumming"; run: Run; play: Strumming }
    | { readonly at: "exercise"; run: Run; deck: Deck };
  let sounding: Sounding = { at: "silent" };

  /** A drill begins to sound. The state is set first: starting the audio tells listeners, and they must find it. */
  function enter(next: Exclude<Sounding, { at: "silent" }>, start: () => void): void {
    sounding = next;
    start();
    remember({ touch: true, started: true });
  }

  /** Ends the tapping of a song, if there is one, and keeps the lengths of its chords. Says why when there are too few. */
  function keepTaps(): Outcome {
    if (tapping === null) return OK;
    const { song: id, from, times } = tapping;
    tapping = null;
    const song = deps.song(id);
    if (!song || times.length < 2) return OK;
    const timing = withTaps(song.timing, chordCount(song.sheet), from, times, barBeats(preset));
    if (timing === null) return refuse("few-taps", `Tap at least ${String(LEAST_CHANGES)} chord changes, and one more for the end of the last: fewer do not tell the tempo.`);
    const was = song.timing;
    strumFrom = from;
    deps.setTiming(id, timing);
    core.setTempo(timing.bpm);
    core.showToast(`Kept the timing of ${song.title}, at ${String(Math.round(timing.bpm))} bpm`, () => {
      deps.setTiming(id, was);
      return Promise.resolve(OK);
    });
    return OK;
  }

  /** Ends what sounds, if anything: its minutes are logged and its audio stops. */
  function end(): void {
    keepTaps();
    const over = sounding;
    if (over.at !== "silent") {
      // The tempo in force is read while the drill still sounds.
      const reached = tempoInForce();
      // Silent before anything that can tell a listener, so that what it hears then does not end the drill twice.
      sounding = { at: "silent" };
      remember();
      commit(over.run, true, () => reached);
      stopAudio(over);
      remember({ touch: true, started: true, reached: reached === core.tempo() ? null : reached });
    }
    view.refresh();
    refreshBeat();
  }

  function stopAudio(over: Exclude<Sounding, { at: "silent" }>): void {
    switch (over.at) {
      case "click":
        metronome.stop();
        return;
      case "strumming":
        strumScheduler?.stop("all");
        return;
      case "exercise":
        stopDeck(over.deck);
    }
  }

  // -------------------------------------------------------------------------
  // Playing the exercise

  /**
   * The exercise that sounds, on a transport of its own: the runtime the player uses, over the piece of the exercise,
   * looping, with its click. Like the strumming it is made at the fastest tempo of the run and played at a speed of it.
   */
  interface Deck {
    /** The exercise of a scale or arpeggio, or one thing moved through the keys: both play the same way. */
    kind: "scale" | "keys";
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
  const frames = createEmitter();
  const frameMemo = createMemo();
  const stable = createStableVMs();
  /** Goes up whenever the picture jumps instead of moving on: a new run, and each return to the first bar. */
  let cut = 0;

  const deckNow = (): Deck | undefined => (sounding.at === "exercise" ? sounding.deck : undefined);

  function stopDeck(d: Deck): void {
    d.unsubscribe();
    d.runtime.dispose();
    frames.emit();
  }

  const barsOf = (d: Deck): number => d.loops * d.bars + Math.max(0, d.runtime.getSnapshot().position.bar);

  /** What the deck plays now: the exercise of the drill, or the drill through the keys; either is made again at any tempo. */
  interface Playable {
    kind: "scale" | "keys";
    /** What it is made from, the tempo apart: the tempo only moves its speed. */
    key: string;
    piece: PreparedPiece;
    make(bpm: number): Made;
  }

  function playable(): Playable | { error: Extract<Outcome, { ok: false }> } {
    if (kind === "keys") {
      const made = keysMade();
      if (!made.ok) return { error: refuse(made.reason, made.message) };
      return {
        kind: "keys",
        key: JSON.stringify({ ...keysRecipe(0) }),
        piece: made.value.piece,
        make(bpm) {
          const again = drillMade(keysRecipe(bpm));
          return again.ok ? { ok: true, value: again.value.piece } : again;
        },
      };
    }
    const made = currentExercise();
    if ("error" in made) return { error: made.error };
    return { kind: "scale", key: exerciseKey(made.recipe), piece: made.piece, make: (bpm) => exercisePiece({ ...made.recipe, bpm }) };
  }

  /**
   * The exercise from its first bar, after the count-in of the app, which comes before every later pass too. `carry`
   * starts it where it was instead, with `bars` bars played, for a piece that is made again because the fastest tempo of
   * the run has moved; from inside a count-in (a tick below 0) it counts in again. Nothing is heard until it is given to
   * {@link soundDeck}.
   */
  function makeDeck(carry?: { tick: number; bars: number }): { ok: true; deck: Deck } | Extract<Outcome, { ok: false }> {
    const made = playable();
    if ("error" in made) return refuse(made.error.reason, made.error.message);
    const bpm = core.tempo();
    const pace = paceOf(bpm);
    let piece = made.piece;
    if (pace.ref !== bpm) {
      const again = made.make(pace.ref);
      if (!again.ok) return refuse(again.reason, again.message);
      piece = again.value;
    }
    const settings = core.settings();
    const bars = Math.max(1, piece.timeline.bars.length);
    const bars0 = carry?.bars ?? 0;
    const tempo = pace.at(bars0);
    const speed = Math.max(MIN_SPEED, tempo / pace.ref);
    const runtime = createRuntime(audio(), piece, {
      mode: "metric",
      countIn: carry === undefined || carry.tick < 0 ? settings.countIn : 0,
      countInEachPass: true,
      lookahead: settings.lookahead,
      camera: settings.camera,
      latencyOffsetMs: settings.latencyMs,
      speed,
      clicks: clickOn,
    });
    runtime.setLoop({ fromBar: 0, toBar: bars - 1 });
    if (carry !== undefined) runtime.seek({ kind: "tick", tick: Math.max(0, carry.tick) });
    const d: Deck = { kind: made.kind, runtime, unsubscribe: () => undefined, piece, key: made.key, ref: pace.ref, bars, loops: Math.floor(bars0 / bars), last: Number.NEGATIVE_INFINITY, speed, tempo };
    return { ok: true, deck: d };
  }

  function soundDeck(d: Deck): void {
    cut++;
    d.unsubscribe = d.runtime.subscribe(() => onDeck(d));
    d.runtime.play();
    // One that goes on where it was starts with none: its next pass has it again.
    d.runtime.setCountIn(core.settings().countIn);
    frames.emit();
  }

  /** The exercise that sounds goes on in a new deck. One that cannot be made any more stops. */
  function remakeDeck(carry: { tick: number; bars: number }): void {
    if (sounding.at !== "exercise") return;
    const made = makeDeck(carry);
    if (!made.ok) {
      end();
      return;
    }
    const old = sounding.deck;
    sounding.deck = made.deck;
    stopDeck(old);
    soundDeck(made.deck);
  }

  function onDeck(d: Deck): void {
    if (deckNow() !== d) return;
    const { tick } = d.runtime.getSnapshot().position;
    // Time runs back only when the loop returns, and the picture jumps to the first bar.
    if (tick < d.last) {
      d.loops++;
      cut++;
    }
    d.last = tick;
    if (config().trainer !== undefined) tuneDeck(d);
    // The key that sounds changes a few times a lap, and the run is counted into the history by the minute.
    if (d.kind === "keys") refreshBeat();
    else commitRun();
    frames.emit();
  }

  /** Brings the speed to what the tempo and the trainer ask for; the piece is made again where it must be faster or slower than the transport goes. */
  function tuneDeck(d: Deck): void {
    const bars = barsOf(d);
    const tempo = paceOf(core.tempo()).at(bars);
    if (tempo > d.ref || tempo < d.ref * MIN_SPEED - 1e-9) {
      const { tick } = d.runtime.getSnapshot().position;
      remakeDeck({ tick, bars });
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
  // Nor do the labels, or a degree that is hidden: they are for the eye, and the drill goes on.
  const exerciseKey = (recipe: ExerciseRecipe): string => JSON.stringify({ ...recipe, bpm: 0, lens: { ...recipe.lens, labels: undefined, hiddenDegrees: undefined } });

  const colorsOf = (piece: PreparedPiece): ColorBy => colorByIn(core.settings().colorBy, fingersOf(piece).fingersKnown);

  /** What the colors on the neck of the drill on the page stand for, as {@link exerciseFrame} draws them. */
  function neckColors(): PracticeState["neckColors"] {
    if (kind !== "scale" && kind !== "keys") return null;
    const made = playable();
    return "error" in made ? null : memo("neck colors", [made.piece, core.settings().colorBy], () => (colorsOf(made.piece) === "finger" ? "finger" : "role"));
  }

  /** The exercise changed under one that sounds: it starts again from its first bar, with no count-in. One that cannot be made any more stops. */
  function restartExercise(): void {
    if (sounding.at !== "exercise") return;
    const made = playable();
    if (!("error" in made) && made.key === sounding.deck.key) return;
    if ("error" in made) end();
    else remakeDeck({ tick: 0, bars: 0 });
    view.refresh();
  }

  /**
   * The exercise as a picture: as it sounds while it plays, else as it opens, the first bars with nothing sounding.
   * At rest it is worked out from the piece alone, with no runtime, so nothing of the audio is started to draw it.
   */
  function exerciseFrame(): PlayFrame | null {
    const settings = core.settings();
    const world = (piece: PreparedPiece, nowMs: number | undefined): Parameters<typeof pictureOf>[1] => ({
      timeline: piece.timeline,
      key: piece.key,
      stable,
      memo: frameMemo,
      look: { depiction: settings.depiction, labels: settings.labels, colorBy: colorsOf(piece) },
      orientation: settings.orientation,
      handedness: settings.handedness,
      cut,
      nowMs,
      ...(kind === "scale" && drill.room() > 0 ? shownFrets(piece) : {}),
    });
    // The scale is played on the neck that is on the page, which stays where it is while all of the drill is on it; else one as long follows the drill.
    const shownFrets = (piece: PreparedPiece): { still: FretWindow } | { frets: number } => {
      const { loFret, hiFret } = drill.viewport();
      const inView = piece.resolved.every((span) => span.every((m) => m.tier === "dimmed" || (m.fret >= loFret && m.fret <= hiFret)));
      return inView ? { still: { loFret, hiFret } } : { frets: hiFret - loFret + 1 };
    };
    // Before the first note and at rest nothing sounds: the picture of a moment just before it, where it is next.
    const before = (piece: PreparedPiece): FretboardFrame =>
      frameMemo("before", [piece, settings.lookahead], () => frameAt(piece.timeline, piece.track, piece.resolved, -1, { lookahead: settings.lookahead }));
    const d = deckNow();
    if (d !== undefined) {
      const s = d.runtime.getSnapshot();
      return frameMemo("playing", [d, s, settings, cut, drill.room(), drill.viewport().loFret], () =>
        pictureOf(
          {
            // The key that comes next shows faintly in the last beats of a key.
            frame: s.position.inCountIn ? before(d.piece) : d.kind === "keys" ? withNextKey(d.piece, s.frame) : s.frame,
            camera: s.camera,
            position: s.position,
            loop: s.transport.loop,
            playing: s.playing,
            countingIn: s.countingIn,
          },
          world(d.piece, s.playing ? core.deps.clock.perfNow() : undefined),
        ),
      );
    }
    const made = playable();
    if ("error" in made) return null;
    return frameMemo("rest", [made.piece, settings, drill.room(), drill.viewport().loFret], () => {
      const shown = {
        frame: before(made.piece),
        camera: viewportFor(made.piece.timeline, 0, settings.camera),
        position: { tick: 0, bar: 0, beat: 1, inCountIn: false },
        loop: undefined,
        playing: false,
        countingIn: false,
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
    const d = deckNow();
    return {
      metronome: memo("metronome", [cfg, index, bar], () => metronomeVM(cfg, click)),
      click: index,
      bar,
      elapsedSeconds,
      strumSlot: place.slot,
      strumChord: place.chord,
      strumLeft: place.left,
      keyIndex: keyIndexNow(),
      tempo: sounding.at === "strumming" ? strumTempo(sounding.play) : d !== undefined ? d.tempo : core.tempo(),
    };
  }

  /** The key of a drill through the keys that sounds now, `null` before the first note and when none sounds. */
  function keyIndexNow(): number | null {
    const d = deckNow();
    if (d === undefined || d.kind !== "keys") return null;
    const s = d.runtime.getSnapshot();
    return s.playing && !s.position.inCountIn ? s.frame.segment : null;
  }

  function currentBeat(): PracticeBeat {
    const next = readBeat();
    if (beat === undefined || !sameFields(beat, next)) beat = next;
    return beat;
  }

  function refreshBeat(): void {
    const before = beat;
    if (currentBeat() !== before) beats.emit();
    commitRun();
  }

  // -------------------------------------------------------------------------
  // Exercises

  const recipeOf = (): ExerciseRecipe | Extract<Outcome, { ok: false }> => {
    const l = drill.exerciseLens(connect);
    if (!l.ok) return l;
    const { tuning, capo } = core.instrument();
    // Only a diagonal has shifts: the choice waits, and does nothing to another shape.
    const settings = exercise.slides === true && l.lens.position?.system !== "diagonal" ? { ...exercise, slides: false } : exercise;
    return { kind: "exercise", lens: l.lens, settings, bpm: core.tempo(), tuning, capo };
  };

  type ExerciseView = PracticeState["exercise"];

  interface ExerciseMade {
    recipe: ExerciseRecipe;
    title: string;
    piece: PreparedPiece;
    state: ExerciseView;
  }

  function currentExercise(): ExerciseMade | { error: Extract<Outcome, { ok: false }>; state: ExerciseView } {
    const l = drill.exerciseLens(connect);
    return memo("exercise", [l.ok ? drill.lens() : null, drill.current().choice, drill.current().key, exercise, connect, core.tempo(), core.instrument()], () => {
      const lensTitle = drill.title(connect);
      // The two settings that only one kind of shape has.
      const system = drill.lens()?.position?.system;
      const shape = system === "diagonal" || system === "blues" ? system : null;
      const none = { lensTitle, shape, connected: connect, choice: exercise, summary: null, preview: null };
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
        state: { ...none, summary, preview: { ribbon: tabRibbonVM(timeline, { startTick: 0, endTick, tick: 0 }), span: { startTick: 0, endTick } }, error: null },
      };
    });
  }

  // -------------------------------------------------------------------------
  // The drill through the keys

  /** The notes of a scale or an arpeggio are spelled in the minor key when its third is a minor one. */
  const keysRecipe = (bpm: number): DrillRecipe => {
    const { tuning, capo } = core.instrument();
    const { thing, order, bars, start } = keysChoice;
    return { kind: "drill", thing, order, bars, start, mode: minorThird(thing) ? "aeolian" : "ionian", bpm, tuning, capo };
  };

  /** The drill as made at `bpm`: at the tempo that is set for what the page shows, and at the fastest of a run for what sounds. */
  const keysMade = (bpm: number = core.tempo()): Made<Drilled> =>
    memo(bpm === core.tempo() ? "keys" : "keys, trained", [keysChoice, bpm, core.instrument()], () => drillMade(keysRecipe(bpm)));

  /** The positions of the chosen scale in the first key, as the player names them. */
  function keysPositions(thing: DrillThing, start: NoteName): readonly Option<string>[] {
    if (thing.kind !== "scale" || !Object.hasOwn(SCALES, thing.scale)) return [];
    const found = positions(core.instrument(), start, thing.scale, thing.system);
    return found.ok ? found.value.map((p) => ({ value: p.id, label: p.label })) : [];
  }

  function keysState(): KeysState {
    const made = keysMade();
    return memo("keys state", [keysChoice, made, core.instrument()], () => ({
      choice: keysChoice,
      roots: TONICS,
      chords: QUALITIES,
      arpeggios: ARPEGGIOS,
      scales: SCALE_OPTIONS,
      systems: KEYS_SYSTEMS,
      positions: keysPositions(keysChoice.thing, keysChoice.start),
      names: made.ok ? made.value.keys : [],
      error: made.ok ? null : made.message,
    }));
  }

  // -------------------------------------------------------------------------
  // The drill on the page

  const gridOf = (): PracticeState["strumming"]["grid"] => memo("grid", [preset], () => strumGridVM(patternOf(preset), null));

  /** Which drill is on the page, what it is called, how long a lap of it is, and whether it can start. */
  function drillNow(): DrillState {
    let id: string;
    let title: string;
    let lapBars = 1;
    let problem: string | null = null;
    switch (kind) {
      case "scale": {
        const made = currentExercise();
        // A position is named by its shape in brackets; the drill is named for what is practiced.
        title = made.state.lensTitle.replace(/ \([^)]*\)$/, "");
        id = `scale:${title}`;
        if ("error" in made) problem = made.state.error;
        else lapBars = Math.max(1, made.piece.timeline.bars.length);
        break;
      }
      case "strumming": {
        const progression = strumWhat === "progression";
        const chords = strumChords();
        title = progression ? chords.title : `Strumming ${chordText(strumChord)}`;
        id = progression && chords.song !== null ? songDrill(chords.song.id) : progression ? `strum:${strumProgressionId}:${noteText(strumOwnKey.tonic)}:${strumOwnKey.mode}` : `strum:${chordText(strumChord)}`;
        const made = progression ? strumProgression().made : round(core.tempo());
        if (made.ok) lapBars = Math.max(1, made.value.timeline.bars.length);
        problem = gridOf().slots.length === 0 ? "This pattern could not be read. Choose another from the list." : progression && !made.ok ? made.message : null;
        break;
      }
      case "keys": {
        const made = keysMade();
        title = made.ok ? made.value.title : drillTitle(keysRecipe(core.tempo()));
        id = `keys:${title}`;
        lapBars = 12 * keysChoice.bars;
        problem = made.ok ? null : made.message;
        break;
      }
      default:
        title = "Just a click";
        id = "click";
    }
    return memo("drill", [kind, id, title, lapBars, problem], () => ({ kind, id, title, lapBars, problem }));
  }

  // -------------------------------------------------------------------------
  // What each drill remembers of itself

  /** What a drill is set up with, apart from its tempo: read back by `applyData`. */
  function dataOf(): unknown {
    switch (kind) {
      case "scale": {
        const r = drill.exerciseLens(connect);
        const lens = r.ok ? r.lens : drill.lens();
        if (lens === null) return null;
        const code = encodeState(appState(lens));
        return code.ok ? code.value : null;
      }
      case "strumming":
        return { pattern: preset.id, what: strumWhat, chord: chordText(strumChord), progression: strumProgressionId, song: strumSong, key: strumOwnKey, shapes: strumShapes };
      case "keys":
        return { thing: keysChoice.thing, order: keysChoice.order, bars: keysChoice.bars, start: keysChoice.start };
      default: {
        const c = config();
        return { beats: c.beatsPerBar, subdivision: c.subdivision, swing: c.swing, levels: c.levels, silentBars: c.silentBars ?? null, timerSeconds: c.timerSeconds ?? null };
      }
    }
  }

  /** Puts the lens of a drill on the neck. The blues boxes run together are a choice of the drill, and the neck opens on the first of them. */
  function showDrillLens(lens: Lens): void {
    connect = lens.position?.id === ALL_BOXES;
    drill.showLens(lens);
  }

  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

  /** Sets up the drill of `rec` as it was left. What cannot be read is left as it is: a device's text is never believed without a look. */
  function applyData(rec: RememberedDrill, view = true): void {
    const { data } = rec;
    if (rec.kind === "scale") {
      if (typeof data !== "string" || data === "") return;
      const plain = drill.lens() ?? { key: drill.current().key, degreesRelativeTo: "key" as const, labels: "degree" as const, colorBy: "role" as const, ghosts: false };
      const { state, warnings } = decodeState(data, appState(plain));
      if (!warnings.every((w) => w.code === "invalid-field")) return;
      if (view) showDrillLens(state.lens);
      else connect = state.lens.position?.id === ALL_BOXES;
      exercise = state.exercise ?? exercise;
      return;
    }
    if (!isObject(data)) return;
    if (rec.kind === "strumming") {
      preset = PRESETS.find((p) => p.id === data.pattern) ?? preset;
      const chord = typeof data.chord === "string" ? chordOf(data.chord) : undefined;
      if (chord !== undefined) strumChord = chord;
      if (data.what === "chord" || data.what === "progression") strumWhat = data.what;
      if (PROGRESSION_PRESETS.some((p) => p.id === data.progression)) {
        strumProgressionId = String(data.progression);
        strumFrom = 0;
      }
      if (strumWhat === "progression") {
        strumSong = typeof data.song === "string" ? data.song : null;
        lastSong = strumSong ?? lastSong;
      }
      const key = readKey(data.key);
      if (key !== undefined) {
        strumOwnKey = key;
      }
      // A drill kept before there was a choice was played in open chords.
      if (strumWhat === "progression") strumShapes = readShapes(data.shapes) ?? FIRST_SHAPES;
      keepStrum();
      return;
    }
    if (rec.kind === "keys") {
      const thing = drillThingOf(data.thing);
      const start = readNote(data.start);
      const order = ORDERS.find((o) => o === data.order);
      const bars = BARS.find((b) => b === data.bars);
      if (thing === undefined || start === undefined || order === undefined || bars === undefined) return;
      keysChoice = { thing, order, bars, start };
      return;
    }
    const number = (v: unknown, min: number, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? Math.round(v) : undefined);
    const beats = number(data.beats, 1, 16);
    const sub = number(data.subdivision, 1, 8) as Subdivision | undefined;
    if (beats === undefined || sub === undefined || ![1, 2, 3, 4, 5, 6, 8].includes(sub)) return;
    const levels = Array.isArray(data.levels) && data.levels.length === beats * sub && data.levels.every((l) => LEVELS.includes(l as ClickLevel)) ? (data.levels as ClickLevel[]) : undefined;
    const play = isObject(data.silentBars) ? number(data.silentBars.play, 1, 16) : undefined;
    const mute = isObject(data.silentBars) ? number(data.silentBars.mute, 1, 16) : undefined;
    const timer = typeof data.timerSeconds === "number" && data.timerSeconds > 0 && data.timerSeconds <= 4 * 3600 ? data.timerSeconds : undefined;
    metronomeInput = {
      beatsPerBar: beats,
      subdivision: sub,
      swing: number(data.swing, 50, 75) ?? 50,
      ...(levels === undefined ? {} : { levels }),
      ...(play === undefined || mute === undefined ? {} : { silentBars: { play, mute } }),
      ...(timer === undefined ? {} : { timerSeconds: timer }),
    };
  }

  let written = "";
  /** The drill the page has come to and what it was set to then; `set` is `null` once that has been kept. */
  let arrived: { id: string; set: string | null } = { id: "", set: null };

  /**
   * Keeps what the drill on the page is set up with, on the device, under its own id: its tempo, its choices, and
   * (when it has sounded) its place in the list of drills to pick up again. A drill that has sounded and is only come
   * past, on the way through the keys or the boxes, stays as it was practiced.
   */
  function remember(patch: { touch?: boolean; started?: boolean; reached?: number | null } = {}): void {
    // The song that was left on the page is still on its way from the storage: what stands there now is not what was left.
    if (kind === "strumming" && strumWhat === "progression" && strumSong !== null && deps.song(strumSong) === undefined) return;
    const d = drillNow();
    const before = remembered.find((r) => r.id === d.id);
    const tempo = core.tempo();
    const trainer = config().trainer ?? null;
    const data = dataOf();
    const set = JSON.stringify([tempo, trainer, data]);
    const asked = patch.touch === true || patch.started === true || patch.reached !== undefined;
    if (arrived.id !== d.id) arrived = { id: d.id, set };
    if (!asked && before?.started === true && arrived.set === set) {
      keepDrills(d.id, remembered);
      return;
    }
    arrived = { id: d.id, set: null };
    const rec: RememberedDrill = {
      id: d.id,
      kind: d.kind,
      title: d.title,
      tempo,
      reached: patch.reached !== undefined ? patch.reached : before !== undefined && before.tempo === tempo ? before.reached : null,
      at: patch.touch === true || before === undefined ? uses + 1 : before.at,
      started: patch.started === true || before?.started === true,
      trainer,
      data,
    };
    // Of the drills that were only looked at, the last of each kind is enough: they must not push out those that were practiced.
    const looked = new Set<DrillKind>();
    const next = [rec, ...remembered.filter((r) => r.id !== d.id)]
      .sort((a, b) => b.at - a.at)
      .filter((r) => {
        if (r.started || r === rec) return true;
        const first = !looked.has(r.kind) && r.kind !== rec.kind;
        looked.add(r.kind);
        return first;
      })
      .slice(0, MAX_REMEMBERED);
    uses = Math.max(uses, rec.at);
    keepDrills(d.id, next);
  }

  function keepDrills(current: string, drills: RememberedDrill[]): void {
    const text = JSON.stringify({ v: 1, current, drills });
    if (text === written) return;
    written = text;
    remembered = drills;
    keptDrills.write(text);
  }

  /** Puts the drill of `rec` on the page: its choices, its tempo and its speed trainer. Without `view` the neck stays as it is. */
  function show(rec: RememberedDrill, view = true): void {
    applyData(rec, view);
    kind = rec.kind;
    metronomeInput = { ...metronomeInput, ...(rec.trainer === null ? {} : { trainer: rec.trainer }) };
    if (rec.trainer === null) delete metronomeInput.trainer;
    metronome.update(config());
    core.setTempo(rec.tempo);
  }

  /** The drills to pick up again: those that have sounded, the one on the page left out, most recent first. */
  function recentOf(): readonly RecentDrill[] {
    const here = drillNow().id;
    const titles = deps.titles();
    const there = (id: string): boolean => !id.startsWith(songDrill("")) || titles.has(id.slice(songDrill("").length));
    return memo("recent", [remembered, here, titles], () =>
      remembered
        .filter((r) => r.started && r.id !== here && there(r.id))
        .sort((a, b) => b.at - a.at)
        .slice(0, RECENT_SHOWN)
        .map((r) => ({ id: r.id, kind: r.kind, title: r.title, tempo: r.reached ?? r.tempo })),
    );
  }

  // -------------------------------------------------------------------------
  // The history the app writes by itself

  /** The tempo of the click drill in force, with its speed trainer. */
  function clickTempo(): number {
    const c = config();
    return Math.round(c.trainer === undefined ? c.bpm : trainerTempo(c, Math.max(1, metronome.place().bar)));
  }

  /** The tempo in force for whatever sounds: the trainer's step, or the tempo that is set. */
  function tempoInForce(): number {
    switch (sounding.at) {
      case "silent":
        return core.tempo();
      case "click":
        // Its own timer has stopped it by the time the drill is ended.
        return metronome.running ? clickTempo() : core.tempo();
      case "strumming":
        return Math.round(strumTempo(sounding.play));
      case "exercise":
        return Math.round(sounding.deck.tempo);
    }
  }

  /** A count of minutes from now, for the drill on the page. */
  function newRun(): Run {
    const d = drillNow();
    return { drill: d.id, title: d.title, focus: FOCUS[d.kind], at: core.deps.clock.perfNow(), from: core.tempo(), counted: 0, lastTo: null, date: null, entry: null };
  }

  const keepEntries = (next: LoggedEntry[]): void => {
    entries = next.slice(-MAX_ENTRIES);
    keptLog.write(JSON.stringify({ entries }));
  };

  /**
   * Counts the minutes of a drill into the history: nothing before it has sounded for a minute, then an entry (or the
   * minutes added to the entry of the same drill on the same day), a minute at a time, and at the end the minutes as
   * they were, rounded.
   */
  function commit(r: Run, final: boolean, tempo: () => number): void {
    const seconds = (core.deps.clock.perfNow() - r.at) / 1000;
    if (seconds < LOGGED_AFTER_SECONDS) return;
    const minutes = final ? Math.max(1, Math.round(seconds / 60)) : Math.floor(seconds / 60);
    const to = tempo();
    if (minutes === r.counted && to === r.lastTo) return;
    const date = r.date ?? core.today();
    const found = entries.find((e) => (r.entry === null ? e.drill === r.drill && e.date === date && !e.byHand : e.id === r.entry));
    const add = Math.max(0, minutes - r.counted);
    const entry: LoggedEntry =
      found === undefined
        ? { id: core.deps.newId(), drill: r.drill, date, title: r.title, focus: r.focus, minutes: add, from: r.from, to, byHand: false }
        : { ...found, minutes: found.minutes + add, to };
    // Noted before the profile tells anyone, so that a look from inside the telling does not count the minutes twice.
    Object.assign(r, { counted: Math.max(r.counted, minutes), lastTo: to, date, entry: entry.id });
    keepEntries(found === undefined ? [...entries, entry] : entries.map((e) => (e === found ? entry : e)));
    if (add > 0) core.updateProfile((p) => ({ ...p, practice: addSession(p.practice, date, add, r.focus) }));
    view.refresh();
  }

  /** The minutes so far of what sounds. */
  function commitRun(): void {
    if (sounding.at !== "silent") commit(sounding.run, false, tempoInForce);
  }

  const historyOf = (): readonly HistoryEntry[] =>
    memo("history", [entries], () =>
      [...entries]
        .reverse()
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        .slice(0, HISTORY_SHOWN)
        .map((e) => ({ id: e.id, date: e.date, title: e.title, minutes: e.minutes, from: e.from, to: e.to, byHand: e.byHand })),
    );

  // -------------------------------------------------------------------------
  // State

  function build(): PracticeState {
    const cfg = config();
    const { items, practice: log } = core.profile();
    const today = core.today();
    const inst = core.instrument();
    const clicking = sounding.at === "click";
    const strummed = sounding.at === "strumming";
    const grid = gridOf();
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
      playing: sounding.at === "silent" ? null : sounding.at === "exercise" ? sounding.deck.kind : sounding.at,
      message: message ?? core.borrowedNote(),
      messageField,
      tempo: core.tempo(),
      drill: drillNow(),
      neckColors: neckColors(),
      recent: recentOf(),
      countIn: core.settings().countIn > 0,
      click: clickOn,
      metronome: memo("metronome state", [cfg, metronomeInput, clicking], () => ({
        running: clicking,
        beatsPerBar: cfg.beatsPerBar,
        subdivision: cfg.subdivision,
        swing: cfg.swing,
        levels: cfg.levels,
        trainer: cfg.trainer ?? null,
        silentBars: cfg.silentBars ?? null,
        timerSeconds: cfg.timerSeconds ?? null,
      })),
      exercise: currentExercise().state,
      keys: keysState(),
      strumming: memo("strumming", [preset, patterns, grid, strumChord, chord, strummed, strumWhat, progression], () => ({
        patternId: preset.id,
        patterns,
        grid,
        chordName: chordText(strumChord),
        chord,
        sounding: strummed,
        what: strumWhat,
        progression,
      })),
      log: memo("log", [log, today], () => practiceLogVM(log, today, HEATMAP_WEEKS)),
      history: historyOf(),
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
    replayStrum(fresh);
    refreshBeat();
  }

  const appState = (lens: AppState["lens"]): AppState => {
    const { tuning, capo } = core.settings();
    return { screen: "practice", key: lens.key, tuning, capo, lens, exercise, strumPattern: preset.text, bpm: core.tempo() };
  };

  const commands: PracticeCommands = {
    setStrumKey(tonic, mode) {
      const had = strumOwnKey;
      if (tonic.letter === had.tonic.letter && tonic.accidental === had.tonic.accidental && mode === had.mode) return;
      strumOwnKey = { tonic, mode };
      keepStrum();
      // Another key is another progression, which starts from its first chord; for the one chord the key does not matter.
      if (strumWhat === "progression") restrum(true);
      view.refresh();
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
    start(want) {
      // One that sounded already is over, and the one that starts now is counted on its own.
      end();
      drill.silence();
      deps.silencePlayer();
      wake();
      kind = want;
      if (kind === "strumming") {
        const made = planStrum(undefined, true);
        if (!made.ok) return refused(made.reason, made.message);
        enter({ at: "strumming", run: newRun(), play: made.play }, made.sound);
        const song = strumWhat === "progression" ? songNow() : null;
        if (song !== null) core.updateStats(song.id, (s) => ({ ...s, lastPlayed: core.today() }));
        done();
        refreshBeat();
        return OK;
      }
      if (kind === "scale" || kind === "keys") {
        const made = makeDeck();
        if (!made.ok) return refused(made.reason, made.message);
        enter({ at: "exercise", run: newRun(), deck: made.deck }, () => soundDeck(made.deck));
        done();
        refreshBeat();
        return OK;
      }
      enter({ at: "click", run: newRun() }, () => metronome.start(config()));
      view.refresh();
      refreshBeat();
      return OK;
    },
    stop() {
      end();
    },
    changeDrill(next) {
      remember();
      end();
      kind = next;
      // A drill that has been practiced brings its own tempo and speed trainer back; one that has not keeps the tempo.
      const rec = remembered.find((r) => r.id === drillNow().id);
      // The neck is there already, as it was left.
      if (rec !== undefined) show(rec, false);
      else remember({ touch: true });
      return done();
    },
    pickRecent(id) {
      const rec = remembered.find((r) => r.id === id && r.started);
      if (rec === undefined) return refused("no-such-drill", "That drill is not in the list any more.");
      remember();
      end();
      show(rec);
      remember({ touch: true });
      return done();
    },
    setKeys(patch) {
      const start = patch.start ?? keysChoice.start;
      let thing = patch.thing ?? keysChoice.thing;
      const order = patch.order ?? keysChoice.order;
      const bars = patch.bars ?? keysChoice.bars;
      if (drillThingOf(thing) === undefined || !ORDERS.includes(order) || !BARS.includes(bars)) return refused("bad-drill", "That is not something the keys can be drilled in.");
      // A scale in another system has other positions: the same number, or the first, is kept.
      if (thing.kind === "scale") {
        const wanted = thing.position;
        const list = keysPositions(thing, start);
        const at = list.some((p) => p.value === wanted) ? undefined : list[0];
        if (at !== undefined) thing = { ...thing, position: at.value };
      }
      keysChoice = { thing, order, bars, start };
      restartExercise();
      return done();
    },
    setConnectBoxes(on) {
      connect = on;
      restartExercise();
      done();
    },
    setCountIn(on) {
      const now = core.settings().countIn;
      core.updateSettings({ countIn: on ? (now > 0 ? now : 1) : 0 });
    },
    setClick(on) {
      if (clickOn === on) return;
      clickOn = on;
      const d = deckNow();
      if (d !== undefined) {
        // The same round, from where it is, with the click on or off.
        const { tick } = d.runtime.getSnapshot().position;
        remakeDeck({ tick, bars: barsOf(d) });
      }
      restrum();
      view.refresh();
    },
    deleteEntry(id) {
      const found = entries.find((e) => e.id === id);
      if (found === undefined) return refused("no-such-entry", "That entry is not in the history any more.");
      // What is sounding goes on being counted, from now, into a new entry.
      if (sounding.at !== "silent" && sounding.run.entry === id) sounding.run = { ...newRun(), from: tempoInForce() };
      keepEntries(entries.filter((e) => e !== found));
      core.updateProfile((p) => ({ ...p, practice: withoutMinutes(p.practice, found.date, found.minutes, found.focus) }));
      return done();
    },
    setExercise(patch) {
      exercise = { ...exercise, ...patch };
      restartExercise();
      done();
    },
    saveExercise(name) {
      if (kind === "keys") {
        const keys = keysMade();
        if (!keys.ok) return refused(keys.reason, keys.message);
        const title = name?.trim() || keys.value.title;
        deps.add({ kind: "exercise", id: core.deps.newId(), title, addedOn: core.today(), recipe: keysRecipe(core.tempo()) });
        core.showToast(`Saved ${title}`);
        return done();
      }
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
      keepTaps();
      strumWhat = what;
      restrum(true);
      done();
    },
    setStrumProgression(id) {
      const song = lastSong !== null && id === `${SONG}${lastSong}` && deps.song(lastSong) ? lastSong : null;
      if (song === null && !PROGRESSION_PRESETS.some((p) => p.id === id)) return refused("no-such-progression", "That progression does not exist.");
      keepTaps();
      strumSong = song;
      if (song === null) strumProgressionId = id;
      strumFrom = 0;
      restrum(true);
      return done();
    },
    startProgressionAt(chord) {
      if (strumWhat !== "progression" || strumChords().chords[chord] === undefined) return refused("no-such-chord", "The progression has no such bar.");
      strumFrom = chord;
      return commands.start("strumming");
    },
    startTapping(from = strumFrom) {
      const song = strumWhat === "progression" ? songNow() : null;
      if (song === null || strumChords().chords[from] === undefined) return refused("no-song", "Open a song from the Library first.");
      end();
      deps.silencePlayer();
      strumFrom = from;
      tapping = { song: song.id, from, times: [] };
      return done();
    },
    tapChord(atMs) {
      if (tapping === null) return;
      const at = atMs ?? core.deps.clock.perfNow();
      const { from, times } = tapping;
      // A key that bounces is one tap.
      if (!Number.isFinite(at) || at - (times.at(-1) ?? -Infinity) < BOUNCE_MS) return;
      tapping = { ...tapping, times: [...times, at] };
      if (from + times.length === strumChords().chords.length) commands.finishTapping();
      else view.refresh();
    },
    undoTap() {
      if (tapping === null) return;
      tapping = { ...tapping, times: tapping.times.slice(0, -1) };
      view.refresh();
    },
    finishTapping() {
      const r = keepTaps();
      return r.ok ? done() : refused(r.reason, r.message);
    },
    cancelTapping() {
      tapping = null;
      done();
    },
    countSong(times) {
      const song = songNow();
      const next = song?.timing ? counted(song.timing, times) : null;
      if (song === null || next === null) return refused("no-such-count", "This song cannot be counted that way: the tempo or the beats would be out of what the app plays.");
      const tempo = core.tempo();
      deps.setTiming(song.id, next);
      core.setTempo(tempo * times);
      restrum(true);
      return done();
    },
    setProgressionShapes(patch) {
      const next = { ...shapesNow(), ...patch };
      if (readShapes(next) === undefined || !stringSets(core.instrument()).some((s) => sameStrings(s.value, next.strings))) return refused("no-such-shapes", "These strings cannot be used.");
      strumShapes = next;
      keepStrum();
      restrum();
      return done();
    },
    saveStrumProgression(name) {
      if (strumWhat !== "progression") return refused("no-progression", "Choose a progression to strum first.");
      if (songNow() !== null) return refused("in-library", "This song is in the Library already.");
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
    openInPlayer() {
      if (kind === "click") return refused("nothing-to-open", "A click has no notes to open in Play.");
      if (kind === "keys") {
        const made = keysMade();
        if (!made.ok) return refused(made.reason, made.message);
        end();
        deps.play({ itemId: null, kind: "exercise", title: made.value.title, artist: null, piece: made.value.piece, song: null });
        return done();
      }
      if (kind === "scale") {
        const made = currentExercise();
        if ("error" in made) return refused(made.error.reason, made.error.message);
        end();
        deps.play({ itemId: null, kind: "exercise", title: made.title, artist: null, piece: made.piece, song: null });
        return done();
      }
      if (strumWhat === "progression") {
        const { made } = strumProgression();
        if (!made.ok) return refused(made.reason, made.message);
        end();
        deps.play({ itemId: null, kind: "progression", title: strumChords().title, artist: null, piece: made.value, song: null });
        return done();
      }
      const made = strumPiece(preset, strumChord, core.instrument(), core.tempo(), STRUM_BARS);
      if (!made.ok) return refused(made.reason, made.message);
      end();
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
      keepEntries([...entries, { id: core.deps.newId(), drill: null, date, title: what, focus: what, minutes, from: null, to: null, byHand: true }]);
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
      keepEntries(entries.filter((e) => e.date !== date));
      return done();
    },
    async copyLink() {
      const lens = drill.lens();
      if (lens === null) return refused("no-scale", "No scale holds all of these intervals, so this set can be shown but not kept or shared. Take one away.");
      const r = await copyLink(core, appState(lens));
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
      if (kind !== "scale") end();
      kind = "scale";
      showDrillLens(state.lens);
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

  // What the last visit left: each kind of drill as it was last set up, then the one that was on the page, with its
  // tempo. A first visit opens on A minor pentatonic, box 1, at 80 bpm (J71), which is what the drill's own view has.
  const left = readDrills(readJson(keptDrills.read()));
  remembered = left.drills;
  uses = Math.max(0, ...remembered.map((r) => r.at));
  for (const each of ["scale", "strumming", "keys", "click"] as const) {
    const latest = remembered.filter((r) => r.kind === each).sort((a, b) => b.at - a.at)[0];
    // The neck comes back as it was left, which may be another view than that of the last scale drilled.
    if (latest !== undefined) applyData(latest, !drill.restored);
  }
  const onThePage = remembered.find((r) => r.id === left.current);
  if (onThePage === undefined) core.setTempo(FIRST_TEMPO);
  else show(onThePage, !drill.restored);
  // Written once after a burst of changes, not at every refresh: a refresh is cheap and this is not.
  let remembering = false;
  view.onStale(() => {
    if (remembering) return;
    remembering = true;
    queueMicrotask(() => {
      remembering = false;
      remember();
    });
  });

  let last = { tempo: core.tempo(), instrument: core.instrument(), countIn: core.settings().countIn };
  core.onChange(() => {
    const now = { tempo: core.tempo(), instrument: core.instrument(), countIn: core.settings().countIn };
    if (!sameFields(last, now)) {
      const tempoMoved = now.tempo !== last.tempo;
      const instrumentMoved = now.instrument !== last.instrument;
      // It holds from the next pass on; a count-in that is running goes on to its end.
      if (now.countIn !== last.countIn) deckNow()?.runtime.setCountIn(now.countIn);
      if (tempoMoved) metronome.update(config());
      last = now;
      if (tempoMoved || instrumentMoved) restrum();
      // The exercise is made again for another instrument; for another tempo only its speed moves.
      if (instrumentMoved) restartExercise();
      const d = deckNow();
      if (tempoMoved && d !== undefined) tuneDeck(d);
    }
    view.refresh();
  });
  // Another key, scale or shape: the drill is another one at once, and one that sounds goes on in it from its first bar.
  drill.onStale(() => {
    restartExercise();
    view.refresh();
  });
  drill.onOpened(() => {
    if (kind !== "scale") {
      end();
      kind = "scale";
    }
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
    openSong(id) {
      if (!deps.song(id)) return refuse("not-found", "That song is no longer in the Library.");
      remember();
      end();
      kind = "strumming";
      strumWhat = "progression";
      strumSong = id;
      lastSong = id;
      strumFrom = 0;
      // One that was practiced before comes back in its tempo and its shapes.
      const rec = remembered.find((r) => r.id === songDrill(id));
      if (rec === undefined) {
        const { timing } = deps.song(id) ?? {};
        if (timing) core.setTempo(timing.bpm);
        remember({ touch: true });
      } else show(rec, false);
      return done();
    },
    songGone(id) {
      if (lastSong === id) lastSong = null;
      if (strumSong !== id) return;
      tapping = null;
      if (sounding.at === "strumming" && strumWhat === "progression") end();
      strumSong = null;
      strumFrom = 0;
      view.refresh();
    },
    sounds: () => sounding.at !== "silent",
    silence: end,
    dispose() {
      end();
      metronome.dispose();
      strumScheduler?.dispose();
    },
  };
}
