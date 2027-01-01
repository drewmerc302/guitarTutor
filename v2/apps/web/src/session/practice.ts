/** Practice: the metronome, exercises over the view on the neck, strumming patterns and the log. */

import type { AppState, ChordSymbol, ClickLevel, ColorBy, FretboardFrame, ExerciseSettings, IsoDate, Key, LabelMode, Lens, MetronomeConfig, MetronomeInput, NoteName, ScaleId, SpeedTrainer, SilentBars, Subdivision, FretWindow } from "@gt/contracts";
import { planWindow } from "@gt/audioplan";
import { positions } from "@gt/fretboard";
import { resolveMetronome, tempoFromTaps, trainerTempo } from "@gt/generators";
import { frameAt, viewportFor } from "@gt/lens";
import { PROFILE_LIMITS, decodeState, encodeState } from "@gt/persistence";
import { addSession, emptyItemStats, isIsoDate } from "@gt/practice";
import { secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { PROGRESSION_PRESETS, SCALES, pc, resolvePreset } from "@gt/theory";
import { chordDiagramVM, exerciseVM, metronomeVM, neckVM, practiceLogVM, progressionVM, strumGridVM, tabRibbonVM } from "@gt/viewmodels";
import { visualAudioTime } from "../audio";
import { START_LEAD_SECONDS, createRuntime, createScheduler, type Runtime, type SchedulePlan } from "../transport";
import { clickSound } from "./clickSound";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_EXERCISE, fingerless, labelsIn, type LabelGroup } from "./defaults";
import { TURNS, UP, drillMade, drillTitle, hasShape, keyFrets, stringNames, withNextKey, type Drilled } from "./drill";
import { ALL_BOXES, choiceOf, type Explorer } from "./explore";
import { FIRST_KEY, keyChoice, readJson, readKey, readNote } from "./keys";
import { NAME_MAX_CHARS, clipText, type PreparedPiece } from "./host/protocol";
import { BAND_PARTS, NO_BAND, NO_DRUMS, bandPlan, bandPlays, beatFor, beatsFor, drumBeats, drumRound, drumsFor, isBand, mixOf, readBand, readDrums, swingWith, type Band, type ClickDrums } from "./band";
import { keysParts, neckParts, noteFacts, progressionBoxes, barsToStrum, sheetStrings, tuningFacts } from "./lesson";
import { lessonPdf, type LessonSheet, type SheetPart } from "./lessonSheet";
import { fileNameOf } from "./library";
import { copyLink, readLink } from "./link";
import type { StrumPreset } from "@gt/generators";
import { PRESETS, barBeats, changesPiece, exerciseInput, exercisePiece, homeKey, patternOf, progressionPiece, progressionRecipe, voiceChords, type Made, type VoicedChord } from "./make";
import { chordCount } from "../import/sheet";
import { songChords, songState, type SheetSong } from "./song";
import { createMetronome, type MetronomeDrums } from "./metronome";
import { LEAST_CHANGES, chordOfBar, counted, partsByBar, withTaps, type SongTiming } from "./timing";
import { MAX_BARS, MAX_TOTAL, NO_PROGRESSION, circleOf, inKey, joined, moved, ownTitle, paletteOf, presetLabel, presetName, presetSteps, readOwn, scalesOf, totalBars, writeOwn, type OwnProgression, type Slot } from "./progression";
import { progressionsWith } from "./fits";
import { FIRST_SHAPES, NECK_AREAS, inForce, isFirst, isPinned, pinnedArea, readShapes, sameStrings, shapesFor, slidPin, stringSets, triadOf, unpinned, type ChordShapes, type PinnedShape } from "./shapes";
import { ARPEGGIOS, QUALITIES, TONICS, chordOf, chordText, minorScale, noteText, plainLens, scaleWords, usualRoot } from "./music";
import type { Loaded } from "./play";
import { createEmitter, createMemo, createView, sameFields } from "./store";
import { createStableVMs } from "./host/stableVMs";
import { colorByIn, fingersOf, pictureOf } from "./picture";
import { MAX_ENTRIES, MAX_REMEMBERED, readDrills, readEntries, withoutMinutes, type LoggedEntry, type RememberedDrill } from "./storage/drills";
import type { DrillRecipe, ExerciseRecipe, MadeItem, NeckSetup, ProgressionRecipe } from "./storage/types";
import { drillThingOf } from "./storage/validate";
import { typed, typedFocus } from "./typed";
import type {
  DrillKind,
  DrillChordShape,
  DrillOrder,
  DrillState,
  DrillSystem,
  DrillThing,
  HistoryEntry,
  TempoLine,
  KeysState,
  LensChoice,
  LensType,
  Option,
  Outcome,
  PlayFrame,
  PracticeBeat,
  PracticeCommands,
  PracticeFacade,
  PracticeState,
  RecentDrill,
  SheetRow,
  SongSheetState,
  ProgressionBox,
  StrumChordState,
  Topic,
} from "./types";

/** The tempo a first drill opens at (J71): eighth notes at 80 are a kind first drill. */
export const FIRST_TEMPO = 80;
/** How long a drill must sound before the app writes it into the history. */
const LOGGED_AFTER_SECONDS = 60;
/** The drills that "Pick up again" lists. */
const RECENT_SHOWN = 5;
/** The history the page is given. */
const HEATMAP_WEEKS = 16;
const PREVIEW_BARS = 2;
const MAX_TAPS = 8;
const LEVELS: readonly ClickLevel[] = ["accent", "normal", "soft", "silent"];
const DAY_MINUTES = 24 * 60;
/** The slowest the transport plays a piece: a quarter of the speed it was made at. */
const MIN_SPEED = 0.25;
/** How a change reaches the strumming that sounds: from its beginning, at the next bar line, or at once in the same place. */
type Going = "fresh" | "bar" | "now";
/** A bar line nearer than this is too near to change anything at: the one after it is taken. */
const HANDOVER_SECONDS = 0.02;
/** The new round begins this much before its bar line, so that nothing on the line is lost to rounding. */
const LINE_SECONDS = 1e-4;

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

const patternById = (id: unknown): StrumPreset | undefined => PRESETS.find((p) => p.id === id);

/** Two taps closer than this are one, in milliseconds. */
const BOUNCE_MS = 90;
/** What a song is called among the progressions to choose, and its drill among the drills: this before its id. */
const SONG = "song:";
const songDrill = (id: string): string => `strum:${SONG}${id}`;
/** The drill that is only a click. */
const CLICK = "click";

/** What the log's split of time per focus calls each kind of drill. */
const FOCUS: Readonly<Record<DrillKind, string>> = { scale: "Scales", strumming: "Strumming", keys: "Through the keys", click: "Click" };

/** The triads up the neck are struck on every beat. */
const EVERY_BEAT = "S03";
/** What is strummed until the player chooses something else: down, down-up. It goes with most songs. */
const USUAL = "S08";
/** What it was before, and was kept on the device without anybody choosing it: one strum a bar, and on the page of a chord one a beat. */
const USUAL_ONCE = "S01";
const USUAL_CHORD_ONCE = "S03";
/** The bars a chord is strummed for before its lap is over, and the count-in comes again. */
const CHORD_BARS = 4;

/** The counts in a bar of this meter, as the click counts them: three eighths to one in 6/8. */
function countsOf([beats, unit]: readonly [number, number] | readonly number[] = [4, 4]): number {
  const n = beats ?? 4;
  return unit === 8 && n > 3 && n % 3 === 0 ? n / 3 : Math.max(1, n);
}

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

const SCALE_OPTIONS: readonly Option<ScaleId>[] = (Object.keys(SCALES) as ScaleId[]).map((id) => ({ value: id, label: scaleWords(id) }));
const KEYS_SYSTEMS: readonly Option<DrillSystem>[] = [
  { value: "box", label: "Five boxes" },
  { value: "3nps", label: "Three notes a string" },
  { value: "caged", label: "CAGED shapes" },
];
/** The note cycle 4 starts on. */
const CYCLE_START: NoteName = { letter: "C", accidental: 0 };
/** What each kind of thing opens on in the drill through the keys. */
const FIRST_THINGS: KeysState["last"] = {
  note: { kind: "note", pace: 1 },
  chord: { kind: "chord", quality: "maj", shape: "up", pace: 4 },
  arpeggio: { kind: "arpeggio", quality: "m7", shape: "E", pace: 2 },
  scale: { kind: "scale", scale: "minor-pentatonic", system: "box", position: UP, pace: 2 },
  lick: { kind: "lick" },
};
/** What the Scales page opens on in each session. */
const FIRST_SCALE: Lens = {
  key: FIRST_KEY,
  scale: "minor-pentatonic",
  position: { system: "box", id: "box-1" },
  degreesRelativeTo: "key",
  labels: "degree",
  colorBy: "role",
  ghosts: false,
};
/** What the Progressions page opens on in each session, in open chords: I, IV and V in A. */
const FIRST_PROGRESSION = { id: "three-chord", key: { tonic: { letter: "A", accidental: 0 }, mode: "ionian" } as Key } as const;
/** The player's own progression among the presets. */
const OWN = "own";
/** Why it cannot be played while it is empty. The page says it in the box for the first chord. */
const NO_CHORDS = "Add a chord to play your progression.";
/** The page of each kind of lens, and the lens it opens on before one has been chosen there. */
const TOPIC_OF = { scale: "scales", chord: "chords", arpeggio: "arpeggios", triads: "triads", intervals: "intervals" } as const satisfies Record<LensType, Topic>;
const LENS_OF = { scales: "scale", chords: "chord", arpeggios: "arpeggio", triads: "triads", intervals: "intervals" } as const;
const FIRST_LENS: Readonly<Record<LensType, LensChoice>> = {
  scale: { type: "scale", scale: "minor-pentatonic" },
  chord: { type: "chord", quality: "maj" },
  arpeggio: { type: "arpeggio", quality: "maj" },
  triads: { type: "triads", quality: "maj" },
  intervals: { type: "intervals", degrees: ["1", "5"] },
};
/** Drills to pick up again on the page all of them start from. */
const HUB_SHOWN = 4;
const ORDERS: readonly DrillOrder[] = ["fourths", "fifths", "half-steps"];
/** The notes of a scale or an arpeggio are spelled in a minor key when the third is a minor one. */
const minorThird = (thing: DrillThing): boolean =>
  thing.kind === "scale" ? Object.hasOwn(SCALES, thing.scale) && SCALES[thing.scale].intervals[2] === 3 : thing.kind === "chord" || thing.kind === "arpeggio" ? /^m(?!aj)/.test(thing.quality) || thing.quality === "dim" : thing.kind === "lick";

export interface PracticeDeps {
  /** The view of the neck on the page. The drill of a scale, a chord or an arpeggio is made from it. */
  explorer: Explorer;
  /** Loads a piece into the player and shows it. */
  play(loaded: Loaded): void;
  /** Pauses the player. */
  silencePlayer(): void;
  /** Adds an exercise to the library. The title of the one that is there already when it was saved before, and then nothing is added. */
  add(item: MadeItem, named?: boolean): string | null;
  /** The id of the item that is just like this one, if it was saved before. */
  savedAs(item: Pick<MadeItem, "recipe" | "setup">): string | undefined;
  /** A saved exercise or progression, by id. */
  made(id: string): MadeItem | undefined;
  /** Whether it was saved just as this is. */
  isAs(item: MadeItem, now: Pick<MadeItem, "recipe" | "setup">): boolean;
  /** Puts it in the place of the one with its id; nothing when that is gone. */
  update(item: MadeItem): void;
  /** The saved progressions that open on their page, by title. */
  progressions(): readonly { readonly id: string; readonly title: string }[];
  /** Opens a song of the library where it is played. */
  openItem(id: string): void;
  /** Titles of the library items by id. */
  titles(): ReadonlyMap<string, string>;
  /** A song of the library that has a chord sheet; `null` when there is none, `undefined` while the library is still being read. */
  song(id: string): SheetSong | null | undefined;
  /** Every song of the library that has a chord sheet, by title. */
  sheets(): readonly SheetRow[];
  /** Keeps how long the chords of a song last; `null` forgets it. */
  setTiming(id: string, timing: SongTiming | null): void;
  /** How a scale is run before the player has chosen; the usual way when left out. */
  exercise?: ExerciseSettings;
  /** The strumming pattern before the player has chosen, by id; the usual one when left out. */
  pattern?: string;
  /** Whether a scale is run from its lowest root to its highest and no further; none is when left out. */
  rootToRoot?(scale: ScaleId): boolean;
}

export interface Practice extends PracticeFacade {
  refresh(): void;
  /** Puts a song of the library up as the progression, from its first chord. */
  openSong(id: string): Outcome;
  /** The same, at a bar (from 1) and a tempo: the player's way back to the words. */
  openSongAt(id: string, bar: number, bpm: number): Outcome;
  /** Puts a saved progression back on its page as it was saved. */
  openProgression(item: MadeItem, recipe: ProgressionRecipe): Outcome;
  /** Puts a saved exercise back on its page as it was saved; `null` when it was saved before the page was kept with it, and only the player can play it. */
  openExercise(item: MadeItem): Outcome | null;
  /** Counts minutes of a song that sounded in the player into the history. */
  logSong(id: string, title: string, minutes: number, bpm: number): void;
  /** The same for the band of the Jam page. */
  logJam(title: string, minutes: number, bpm: number): void;
  logLick(title: string, minutes: number, bpm: number): void;
  logTechnique(title: string, minutes: number, bpm: number): void;
  /** A song was taken out of the library. */
  songGone(id: string): void;
  /** Reads again what the device keeps of the drills and the history, after a saved copy was put in their place. The page stays as it is. */
  reread(): void;
  /** The first lessons add to the same history: what they added is read, and nothing else. */
  rereadLog(): void;
  /** Whether a drill sounds. */
  sounds(): boolean;
  /** Stops the metronome and the strum preview. */
  silence(): void;
  dispose(): void;
}

const NOTES_TO_A_BEAT: Readonly<Record<ExerciseSettings["rhythm"], number>> = { quarters: 1, eighths: 2, triplets: 3, sixteenths: 4, quintuplets: 5, sextuplets: 6 };

/** How fast a drill through the keys goes, in words. A lick has a rhythm of its own. */
function paceFact(thing: DrillThing): string[] {
  if (thing.kind === "lick") return [];
  const [one, many] = thing.kind === "chord" ? ["beat to a chord", "beats to a chord"] : ["note to a beat", "notes to a beat"];
  return [`${String(thing.pace)} ${thing.pace === 1 ? one : many}`];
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

export function createPractice(core: Core, deps: PracticeDeps): Practice {
  /** The view of the neck on the page: the drill of a scale, a chord or an arpeggio is made from it. */
  const drill = deps.explorer;
  const keptStrum = core.kept("practice-strumming");
  const memo = createMemo();
  const beats = createEmitter();
  let message: string | null = null;
  let messageField: string | null = null;
  let metronomeInput: MetronomeInput = { beatsPerBar: 4, subdivision: 1, swing: 50 };
  let clickDrums: ClickDrums = NO_DRUMS;
  let taps: number[] = [];
  let exercise: ExerciseSettings = deps.exercise ?? DEFAULT_EXERCISE;
  /** Blues boxes: the drill runs through all of them, whichever is on view. */
  let connect = false;
  const usual = patternById(deps.pattern ?? USUAL) ?? (PRESETS[0] as (typeof PRESETS)[number]);
  const strumKept = readJson(keptStrum.read()) as { v?: unknown; pattern?: unknown; chordPattern?: unknown } | undefined;
  /** The pattern in four that the player chose last, for a progression or a song that has none of its own yet. */
  let picked = patternById(strumKept?.pattern) ?? usual;
  let preset = picked;
  let strumProgressionId = PROGRESSION_PRESETS[0]?.id ?? "";
  /** The song that is strummed in place of a preset, by its id in the library, and the last one that was: its page opens on it again. */
  let strumSong: string | null = null;
  let lastSong: string | null = null;
  /** The chord of the progression it starts from, by index. Another progression starts from its first again. */
  let strumFrom = 0;
  /** The taps of a song's chords along with the recording: when each began, the first of them the chord at `from`. */
  let tapping: { readonly song: string; readonly from: number; readonly times: readonly number[] } | null = null;
  /** The key of the strummed progression: Practice's own, kept on the device. */
  let strumOwnKey: Key = readKey((readJson(keptStrum.read()) as { key?: unknown } | undefined)?.key) ?? FIRST_PROGRESSION.key;
  /** The progression the player made, in its own key: the one on the page when `strumProgressionId` is `OWN`. */
  let own: OwnProgression = readOwn((readJson(keptStrum.read()) as { own?: unknown } | undefined)?.own) ?? NO_PROGRESSION;
  /** How its chords are played: open chords until the player chooses. */
  let strumShapes: ChordShapes = readShapes((readJson(keptStrum.read()) as { shapes?: unknown } | undefined)?.shapes) ?? FIRST_SHAPES;
  /** The pattern a chord is strummed in on its own page, whichever chord it is. */
  let chordPattern = (strumKept?.v !== 2 && strumKept?.chordPattern === USUAL_CHORD_ONCE ? undefined : patternById(strumKept?.chordPattern)) ?? usual;
  /** Who plays along with a progression, and how loud. */
  let band: Band = readBand((readJson(keptStrum.read()) as { band?: unknown } | undefined)?.band) ?? NO_BAND;
  const keepStrum = (): void => keptStrum.write(JSON.stringify({ v: 2, key: strumOwnKey, shapes: strumShapes, pattern: picked.id, chordPattern: chordPattern.id, own: writeOwn(own), band }));
  /** The page of a chord is on, which has a pattern of its own. */
  const onChord = (): boolean => kind === "scale" && drill.current().choice.type === "chord";
  /** The strumming pattern of the page: the chord's, or that of the progressions and the songs. */
  const patternNow = (): StrumPreset => (onChord() ? chordPattern : preset);
  /** The swing the beat of the band gives the strumming. A song has no band. */
  const swingNow = (): number | undefined => (strumSong === null ? swingWith(band, preset) : undefined);
  /** With the drums the click is a choice of its own, and off until it is asked for. */
  const drumsClick = (): boolean => kind === "strumming" && strumSong === null && band.drums.on;
  const clickNow = (): boolean => (drumsClick() ? band.click : clickOn);
  /** What the drills keep of themselves, and the entries the app wrote into the history, both on the device. */
  const keptDrills = core.kept("practice-drills");
  const keptLog = core.kept("practice-log");
  /** Each kind of lens as it was left, for when its page is opened again. */
  const lensLeft: Partial<Record<LensType, LensChoice>> = {};
  /** The drill on the page. */
  let kind: DrillKind = "scale";
  /** The click that goes with a scale or the keys. */
  let clickOn = true;
  /** What the drill through the keys moves: its own choices, which no other screen reads. */
  let keysChoice: KeysState["choice"] = {
    thing: FIRST_THINGS.note,
    order: "fourths",
    start: CYCLE_START,
  };
  /** What was last chosen of each kind of thing that goes through the keys. */
  let lastThings = FIRST_THINGS;
  /** The pages that open on what they open on in every session, and have not been opened in this one. */
  const unopened = new Set<Topic>(["scales", "progressions"]);
  let remembered: RememberedDrill[] = [];
  /** Counts up with each use of a drill, so that the most recent has the biggest. */
  let uses = 0;
  let entries: LoggedEntry[] = readEntries(readJson(keptLog.read()));

  const audio = (): ReturnType<Core["deps"]["audio"]>["runtime"] => core.deps.audio().runtime;
  const wake = (): void => void core.deps.audio().resume()?.catch(() => undefined);

  // -------------------------------------------------------------------------
  // Metronome

  const config = (): MetronomeConfig => memo("config", [metronomeInput, core.tempo()], () => resolveMetronome({ ...metronomeInput, bpm: core.tempo() }));
  const drumBeat = () => drumsFor(clickDrums, config().beatsPerBar);
  const metronomeDrums = (): MetronomeDrums | undefined =>
    memo("metronome drums", [drumBeat(), clickDrums.click], () => {
      const beat = drumBeat();
      const round = beat === undefined ? undefined : drumRound(beat);
      return round === undefined ? undefined : { round, mix: mixOf({ ...NO_BAND, drums: { ...NO_BAND.drums, on: true } }), click: clickDrums.click };
    });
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
    metronome.update(config(), metronomeDrums());
    view.refresh();
    refreshBeat();
  }

  /** The eighths of the click swing with the drums, or each would stumble over the other. */
  function swingWithDrums(input: MetronomeInput): Pick<MetronomeInput, "swing"> {
    const beat = drumsFor(clickDrums, input.beatsPerBar ?? config().beatsPerBar);
    return beat === undefined || (input.subdivision ?? config().subdivision) !== 2 ? {} : { swing: Math.round(beat.swing) };
  }

  /** Other beats in the bar, or another division of them: the beats that stay sound as loud as they were made. */
  function setClicks(patch: Pick<MetronomeInput, "beatsPerBar"> | Pick<MetronomeInput, "subdivision">): void {
    const was = config();
    const plain = resolveMetronome({ ...metronomeInput, ...patch, levels: [] });
    const levels = plain.levels.map((level, i) => {
      const beat = Math.floor(i / plain.subdivision);
      const sub = i % plain.subdivision;
      if (sub > 0 && plain.subdivision !== was.subdivision) return level;
      return was.levels[beat * was.subdivision + sub] ?? level;
    });
    const sameBeat = !("subdivision" in patch) && drumsFor(clickDrums, plain.beatsPerBar) === drumBeat();
    setMetronome({ ...patch, levels, ...(sameBeat ? {} : swingWithDrums(patch)) });
  }

  // -------------------------------------------------------------------------
  // The strum preview

  /**
   * What sounds of the strumming. `starts` is the tick each chord of the piece starts at.
   * The piece is made at the fastest tempo of the run and played at `speed` of it, so `loopSeconds` is one round as it
   * sounds. `bars0` bars had been played at `at0` (context time): the bars since are counted on from there.
   */
  interface Strumming {
    piece: PreparedPiece;
    origin: number;
    loopSeconds: number;
    speed: number;
    bars: number;
    starts: readonly number[];
    /** Whether the pattern runs on over the bars, whatever the chords do, instead of beginning again with each. */
    through: boolean;
    /** Index of the chord the piece begins with: the piece is the progression, gone round to where it starts from. */
    first: number;
    bars0: number;
    at0: number;
    /** The count-in before it: how many counts, how many of them in a bar, and the seconds of one. */
    count: { of: number; bar: number; seconds: number };
    /** What is handed to the sound. */
    plan: SchedulePlan;
  }
  let strumScheduler: ReturnType<typeof createScheduler> | undefined;

  /** The chords of the progression in the key, with what is shown of each. Nothing here depends on the tempo or the pattern. */
  interface StrumChords {
    song: SongSheetState | null;
    /** The beats each chord of a tapped song lasts, 0 for a bar, and its exact tempo. */
    timing: SongTiming | null;
    key: Key;
    chords: { chord: ChordSymbol; bars: number }[];
    /** The same as the boxes of the page: a chord for all the bars it stands. Empty for a song. */
    slots: readonly Slot[];
    picks: readonly VoicedChord[];
    /** How they are played, with a pin only where it is in force. */
    how: ChordShapes;
    shown: StrumChordState[];
    keyLabel: string;
    title: string;
    /** What is wrong with the preset in this key, in words. */
    error: string | null;
  }

  /** The choice as this instrument can have it: strings it does not have give way to its first group. A song has no pin. */
  const shapesNow = (): ChordShapes => {
    const sets = stringSets(core.instrument());
    const how = songNow() === null ? strumShapes : unpinned(strumShapes);
    const has = sets.some((s) => sameStrings(s.value, how.strings));
    return has || sets[0] === undefined ? how : { ...how, strings: sets[0].value };
  };

  /** The song that is strummed; `null` when it is a preset, and when the song is not in the library. */
  const songNow = (): SheetSong | null => (strumSong === null ? null : (deps.song(strumSong) ?? null));

  /** The shapes of these chords as they are to be played, one for each. */
  const picksFor = (chords: readonly ChordSymbol[], how: ChordShapes): readonly VoicedChord[] =>
    isFirst(how, chords)
      ? // The first shape of each chord is the open one where there is one, and otherwise the lowest on the neck.
        voiceChords(core.instrument(), chords.map((chord) => ({ chord, voicing: 0 })))
      : shapesFor(core.instrument(), chords, how);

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
      const how = shapesNow();
      const picks = picksFor(chords.map((c) => c.chord), how);
      return { song: songState(song), timing: song.timing, key, chords, slots: [], picks, how, ...shownOf(key, chords, picks, written), title: song.title, error: null };
    });

  const strumChords = (): StrumChords => {
    const song = songNow();
    return song !== null ? chordsOfSong(song) : strumProgressionId === OWN ? chordsOfOwn() : chordsOfPreset();
  };

  const chordsOfPreset = (): StrumChords =>
    memo("strum chords", [strumProgressionId, strumOwnKey, strumShapes, core.instrument()], () => {
      const key = strumOwnKey;
      const found = PROGRESSION_PRESETS.find((p) => p.id === strumProgressionId);
      const resolved = found === undefined ? undefined : resolvePreset(found, key);
      if (found === undefined || resolved === undefined || !resolved.ok) {
        const label = progressionVM(key, [], null).keyLabel;
        return { song: null, timing: null, key, chords: [], slots: [], picks: [], how: unpinned(shapesNow()), shown: [], keyLabel: label, title: label, error: "This progression does not exist in this key." };
      }
      const slots = joined(resolved.value.map((chord, i) => ({ chord, bars: found.bars?.[i] ?? 1, voicing: null })));
      return chordsOfSlots(key, slots, (keyLabel) => `${presetLabel(found, key)} in ${keyLabel}`);
    });

  /** A chord for every bar of the boxes, each in the shape that comes by itself or the one that was chosen for its box. */
  function chordsOfSlots(key: Key, slots: readonly Slot[], title: (keyLabel: string) => string): StrumChords {
    const chords = slots.flatMap((s) => Array.from({ length: s.bars }, () => ({ chord: s.chord, bars: 1 })));
    const chosen = slots.flatMap((s) => Array.from({ length: s.bars }, () => s.voicing));
    const how = inForce(core.instrument(), shapesNow(), slots.map((s) => s.chord));
    const picks = picksFor(chords.map((c) => c.chord), how).map((v, i) => {
      const at = chosen[i] ?? null;
      return at === null || v.options.length === 0 ? v : { ...v, pick: at % v.options.length };
    });
    const { shown, keyLabel } = shownOf(key, chords, picks);
    return { song: null, timing: null, key, chords, slots, picks, how, shown, keyLabel, title: title(keyLabel), error: slots.length === 0 ? NO_CHORDS : null };
  }

  const chordsOfOwn = (): StrumChords =>
    memo("own chords", [own, strumShapes, core.instrument()], () =>
      chordsOfSlots(own.key, own.slots, (keyLabel) => (own.slots.length === 0 ? ownTitle([]) : `${ownTitle(own.slots)} in ${keyLabel}`)),
    );

  /** What the page shows of every box. */
  const boxesOf = (c: StrumChords): ProgressionBox[] =>
    memo("boxes", [c], () => {
      let from = 0;
      return c.slots.map((slot) => {
        const [shown, v, at] = [c.shown[from], c.picks[from], from];
        from += slot.bars;
        const { name = chordText(slot.chord), numeral = "", triad = null, diagram = null } = shown ?? {};
        return { from: at, bars: slot.bars, name, numeral, triad, diagram, shape: v === undefined || v.options.length < 2 ? null : { at: v.pick + 1, of: v.options.length }, pinned: isPinned(c.how.pin, slot.chord), scales: scalesOf(slot.chord, c.key) };
      });
    });

  /** Puts a progression back, for an Undo. A song that has the page by then goes on as it is. */
  function putBack(was: { id: string; key: Key; own: OwnProgression; shapes: ChordShapes; from: string | null }, going?: Going): Promise<Outcome> {
    strumProgressionId = was.id;
    strumOwnKey = was.key;
    own = was.own;
    if (strumSong === null) strumShapes = was.shapes;
    keepStrum();
    if (strumSong === null) {
      strumFrom = 0;
      restrum(going);
      comesFrom(was.from);
    }
    return Promise.resolve(done());
  }

  /** Shapes that were chosen one by one are of the place they were chosen in: in another one the chords are in those that come by themselves. */
  function forgetChosen(): void {
    if (strumSong === null && strumProgressionId === OWN) own = { ...own, slots: own.slots.map((s) => ({ ...s, voicing: null })) };
  }

  /** After a change of the chords: the shape that was pinned (`was`) comes off where its chord is not among them any more, and the words for that; `null` where nothing came off. */
  function keepPin(was: PinnedShape | undefined): string | null {
    if (strumShapes.pin === undefined || strumChords().how.pin !== undefined) return null;
    strumShapes = unpinned(strumShapes);
    forgetChosen();
    return was === undefined ? null : `No ${was.chord} in these chords, so it is no longer pinned`;
  }

  /**
   * Changes the boxes on the page, which are the player's own from then on. Start stays with the chord it was on where
   * that is still there. When a preset takes the place of a progression the player had, that one can be had back.
   */
  function changeOwn(change: (slots: readonly Slot[]) => readonly Slot[], said?: string): void {
    if (songNow() !== null) return;
    const from = linked();
    const was = { id: strumProgressionId, key: strumOwnKey, own, shapes: strumShapes, from: from?.id ?? null };
    const { pin } = strumChords().how;
    const replaces = strumProgressionId !== OWN && own.slots.length > 0;
    const { slots } = strumChords();
    let at = 0;
    const start = slots.find((s) => (at += s.bars) > strumFrom);
    own = { key: strumOwnKey, slots: change(slots) };
    strumProgressionId = OWN;
    // A box that was changed where it stands is a new one in its place.
    const same = start === undefined ? -1 : own.slots.indexOf(start);
    const now = same < 0 && start !== undefined && own.slots.length === slots.length ? slots.indexOf(start) : same;
    strumFrom = now < 1 ? 0 : totalBars(own.slots.slice(0, now));
    const off = keepPin(pin);
    keepStrum();
    const words = said ?? (replaces ? "This takes the place of the progression you had" : off);
    if (words !== null) core.showToast(words, () => putBack(was));
    remember();
    // A preset with other chords is a new progression, unless it is one that the player named.
    comesFrom(own.slots.length === 0 || (was.id !== OWN && from?.named !== true) ? null : was.from);
    restrum();
    done();
  }

  function tooLong(): Outcome {
    const words = `A progression has at most ${String(MAX_TOTAL)} bars.`;
    core.showToast(words);
    return refuse("too-many-chords", words);
  }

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

  /** The progression as one piece, strummed in the pattern at `bpm`; `first` is the chord it begins with when it is played from there. */
  const strumProgression = (bpm: number = core.tempo(), first = 0): { recipe: ProgressionRecipe | null; made: Made } => {
    const c = strumChords();
    // One memo for the piece as set, one for the piece as played under a trainer: they would only push each other out.
    return memo(bpm === core.tempo() && first === 0 ? "strum progression" : "strum progression, as played", [c, preset, bpm, first, core.instrument(), swingNow()], () => {
      if (c.error !== null) return { recipe: null, made: { ok: false as const, reason: "no-such-progression", message: c.error } };
      const beats = beatsOf(c);
      if (beats !== null && c.timing !== null) {
        const chords = roundFrom(c.picks.map((pick, i) => ({ pick, beats: beats[i] ?? 1 })), first);
        // The tempo that is shown is a whole number; at the song's own, the song goes as fast as the recording to the hundredth.
        const exact = (bpm * c.timing.bpm) / Math.round(c.timing.bpm);
        return { recipe: null, made: changesPiece(c.key, chords, { preset, bpm: exact, lead: intoBar(beats, first) }, core.instrument(), c.title) };
      }
      const recipe = progressionRecipe(c.key, roundFrom(c.chords, first), roundFrom(c.picks, first), { patternId: preset.id, bpm }, core.instrument(), !isFirst(c.how, c.chords.map((x) => x.chord)));
      return { recipe, made: progressionPiece(recipe, c.title, undefined, swingNow()) };
    });
  };

  /** The bars of the progression, and the one each chord begins in. */
  const barsOfChords = (): NonNullable<PracticeState["strumming"]["progression"]>["bars"] => {
    const c = strumChords();
    const beats = beatsOf(c);
    const bar = barBeats(preset);
    return memo("bars of the chords", [c, beats, bar], () => {
      const lengths = beats ?? c.chords.map((x) => x.bars * bar);
      let at = 0;
      const of = lengths.map((n) => {
        const start = at;
        at += n;
        return Math.floor(start / bar + 1e-6) + 1;
      });
      return { of, count: Math.max(1, Math.ceil(at / bar - 1e-6)), beats: bar };
    });
  };

  /** What the screen shows of the progression: the chords, and the reason it cannot be played when it cannot. */
  function progressionState(): NonNullable<PracticeState["strumming"]["progression"]> {
    const c = strumChords();
    const made = strumProgression().made;
    const key = strumOwnKey;
    const bars = barsOfChords();
    const presets = memo("strum presets", [key], () => PROGRESSION_PRESETS.filter((p) => resolvePreset(p, key).ok).map((p) => ({ value: p.id, label: presetLabel(p, key), name: presetName(p), steps: presetSteps(p, key) })));
    const inst = core.instrument();
    const { handedness } = core.settings();
    // As far as the highest part goes and a fret on, and further where a shape does.
    const hiFret = Math.min(inst.frets, Math.max(15, ...c.picks.flatMap((v) => (v.options[v.pick]?.frets ?? []).map((f) => f ?? 0))));
    const neck = memo("strum neck", [inst, handedness, hiFret], () => neckVM({ instrument: inst, viewport: { loFret: 0, hiFret }, orientation: "horizontal", handedness }));
    const shapes = memo("strum shapes", [c.how, inst], () => ({ ...shapesNow(), stringSets: stringSets(inst), areas: NECK_AREAS.map(({ value, label }) => ({ value, label })) }));
    const beats = beatsOf(c);
    const chords = memo("strum chords shown", [c, beats], () => (beats === null ? c.shown : c.shown.map((s, i) => ({ ...s, beats: beats[i] ?? null }))));
    const tapped = memo("tapping", [tapping, chords.length], () => {
      if (tapping === null) return null;
      const next = tapping.from + tapping.times.length;
      return { at: tapping.times.length === 0 ? null : next - 1, next: next < chords.length ? next : null };
    });
    const from = c.song === null ? linked() : null;
    const saved = deps.progressions();
    // One without a name of the player's is a preset, or the player's own progression, as soon as it is changed.
    const savedId = from !== null && saved.some((s) => s.id === from.id) && (from.named === true || (strumProgressionId === OWN && keptState() === "saved")) ? from.id : null;
    return memo("strum progression state", [c, chords, bars, tapped, presets, strumProgressionId, own, strumFrom, shapes, neck, made.ok ? null : made.message, saved, savedId, from], () => ({
      saved,
      savedId,
      presetId: c.song === null ? strumProgressionId : `${SONG}${c.song.id}`,
      name: c.song !== null ? c.song.title : from?.named === true ? from.title : strumProgressionId === OWN ? "Your progression" : (presets.find((p) => p.value === strumProgressionId)?.name ?? ""),
      ownWaits: strumProgressionId !== OWN && own.slots.length > 0,
      presets,
      song: c.song,
      tapping: tapped,
      key: keyChoice(c.key),
      keyLabel: c.keyLabel,
      title: c.title,
      chords,
      boxes: boxesOf(c),
      palette: memo("palette", [key], () => paletteOf(key)),
      circle: memo("circle", [key], () => circleOf(key)),
      bars,
      startAt: strumFrom,
      shapes,
      pinned: boxesOf(c).find((b) => b.pinned)?.name ?? null,
      area: c.how.pin !== undefined ? pinnedArea(c.how.pin) : (NECK_AREAS.find((a) => a.value === shapes.area) ?? { from: 1, to: 5 }),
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
  function planStrum(was: Strumming | undefined, going: Going): { ok: true; play: Strumming; sound(): void } | Extract<Outcome, { ok: false }> {
    const a = audio();
    const now = a.clock.now();
    // A change during the count-in begins the count-in again.
    const fresh = going === "fresh" || (going === "now" && was !== undefined && now < was.origin);
    const carried = was !== undefined && !fresh;
    const barsNow = carried ? strumBars(was, now) : 0;
    const pace = paceOf(core.tempo());
    const { made } = strumProgression(pace.ref, strumFrom);
    if (!made.ok) return refuse(made.reason, made.message);
    const { timeline } = made.value;
    const speed = strumSpeed(pace, barsNow);
    const seconds = ticksToSeconds(timeline.tempo, timeline.endTick);
    const loopSeconds = seconds / speed;
    const bars = Math.max(1, timeline.bars.length);
    // The bar it is in, also where bars were added or taken away since.
    const done = carried ? ((((now - was.origin) / was.loopSeconds) % 1 + 1) % 1) * (was.bars === bars ? 1 : was.bars / bars) % 1 : 0;
    const from = done * loopSeconds;
    const barSeconds = (ticksToSeconds(timeline.tempo, timeline.bars[0]?.endTick ?? 0) - ticksToSeconds(timeline.tempo, timeline.bars[0]?.startTick ?? 0)) / speed;
    const { timing } = strumChords();
    const songBeats = timing !== null ? beatsOf(strumChords()) : null;
    // A chord that begins inside a bar is heard at once; after a count-in, which ends with a bar, the beats before it are left to pass.
    const into = songBeats === null || !fresh || core.settings().countIn > 0 ? 0 : ticksToSeconds(timeline.tempo, intoBar(songBeats, strumFrom) * 960) / speed;
    // The app's count-in is a bar or two of clicks before the first round, and nothing but clicks.
    const countIn = fresh ? core.settings().countIn : 0;
    const lead = countIn * barSeconds;
    const perBar = countsOf(timeline.bars[0]?.timeSig);
    // The next bar line of what sounds, where the changed round takes over: the same bar of it, a round on, so that there is something before it.
    const wasBar = was === undefined ? 0 : was.loopSeconds / was.bars;
    const line = was === undefined || going !== "bar" ? null : Math.max(0, Math.ceil((now + HANDOVER_SECONDS - was.origin) / wasBar - 1e-6));
    const joined = line === null || was === undefined ? null : { at: was.origin + line * wasBar, into: line === 0 ? 0 : ((line % was.bars) % bars) * barSeconds + loopSeconds };
    const origin = joined !== null ? joined.at - joined.into : carried ? now - from : now + START_LEAD_SECONDS + lead - into;
    const strums = new Map(timeline.events.flatMap((e) => (e.strum === undefined ? [] : [[e.id, e.strum] as const])));
    const cut = was === undefined ? "none" : "unstarted";
    const starts = songBeats !== null ? beatStarts(roundFrom(songBeats, strumFrom), intoBar(songBeats, strumFrom)) : chordStarts(timeline.bars, roundFrom(strumChords().chords, strumFrom).map((c) => c.bars));
    // The bars are counted on from here: from now when the round carries on, from its first bar when it is new.
    const withClick = clickNow();
    const { chords } = strumChords();
    const backing = strumSong === null ? bandPlan(band, preset, roundFrom(chords, strumFrom), patternOf(preset), core.instrument(), chords.slice(0, strumFrom).reduce((n, c) => n + c.bars, 0)) : undefined;
    const plan: SchedulePlan = {
      sources: {
        timeline,
        ...(backing === undefined ? {} : { backing }),
        loop: { a: 0, b: timeline.endTick },
        speed,
        ...(lead > 0 || withClick ? { metronome: { ...resolveMetronome({ bpm: pace.ref, beatsPerBar: 4, subdivision: 1, swing: 50 }), countInBars: countIn } } : {}),
      },
      origin,
      from: joined !== null ? joined.into - LINE_SECONDS : lead > 0 ? -lead : from + into,
      strumOf: (id) => strums.get(id),
      ...(strumSong === null ? { mix: mixOf(band) } : {}),
      // The click comes with the strumming when it is asked for; without it only the count-in is heard.
      ...(lead > 0 && !withClick ? { filter: (e) => e.voice !== "click" || e.time < 0 } : {}),
    };
    const play: Strumming = { piece: made.value, origin, loopSeconds, speed, bars, starts, through: songBeats !== null, first: strumFrom, bars0: barsNow, at0: carried && line !== 0 ? now : origin, count: { of: countIn * perBar, bar: perBar, seconds: barSeconds / perBar }, plan };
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
      if (joined !== null && was !== undefined) {
        // What sounded plays its bar to the end, and nothing of it from the line on.
        const end = joined.at - LINE_SECONDS;
        const { sources, filter, strumOf, mix } = was.plan;
        const left = planWindow(sources, strumScheduler.scheduledUntil() - was.origin, end - was.origin);
        a.sink.cancelAfter(end);
        a.sink.schedule(filter === undefined ? left : left.filter(filter), was.origin, { ...(strumOf === undefined ? {} : { strumOf }), ...(mix === undefined ? {} : { mix: true }) });
      }
      strumScheduler.start(plan, joined !== null ? "none" : cut);
    };
    return { ok: true, play, sound };
  }

  /** The recipe as it is saved, with the band when there is one. */
  const withBand = (recipe: ProgressionRecipe): ProgressionRecipe => (isBand(band) ? { ...recipe, band } : recipe);

  /** The strumming that sounds goes on, changed. One that cannot be made any more stops. */
  function replayStrum(going: Going): void {
    if (sounding.at !== "strumming") return;
    const next = planStrum(sounding.play, going);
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
    if (Math.abs(speed - sounding.play.speed) > 1e-6) replayStrum("now");
  }

  /** The tempo in force for the strumming that sounds: the trainer's step, the tempo when there is none. */
  function strumTempo(play: Strumming): number {
    return paceOf(core.tempo()).at(strumBars(play, audio().clock.now()));
  }

  /** The count of a count-in that is heard now, from 1 in each bar of it; `null` when there is none. */
  function countNow(): number | null {
    const d = deckNow();
    if (d !== undefined) {
      const { playing, position } = d.runtime.getSnapshot();
      if (!playing || !position.inCountIn) return null;
      const bar = countsOf(d.piece.timeline.bars[0]?.timeSig);
      return (((Math.floor(position.beat) % bar) + bar) % bar) + 1;
    }
    if (sounding.at !== "strumming") return null;
    const { count, origin } = sounding.play;
    const { clock } = audio();
    const left = origin - visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs);
    if (count.of === 0 || left <= 0) return null;
    // What is left of it, in counts; a moment before the first one it is still that one.
    const counts = Math.min(count.of, Math.ceil(left / count.seconds - 1e-6));
    return count.bar - ((counts - 1) % count.bar);
  }

  /** The slot of the pattern and the chord of the progression that sound now, each null when none does. A chord on its own page has its pattern alone. */
  function strumPlace(): { slot: number | null; chord: number | null; left: number | null } {
    const none = { slot: null, chord: null, left: null };
    const d = deckNow();
    if (d !== undefined && onChord()) {
      const { playing, position } = d.runtime.getSnapshot();
      return playing && !position.inCountIn ? { ...none, slot: strumGridVM(patternOf(chordPattern), Math.max(0, position.tick)).current } : none;
    }
    if (sounding.at !== "strumming") return none;
    const { play } = sounding;
    const { clock } = audio();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs) - play.origin;
    if (t < 0) return none;
    // The round is one run of the piece at speed 1, stretched or squeezed to `loopSeconds`.
    const tick = secondsToTicks(play.piece.timeline.tempo, (t % play.loopSeconds) * play.speed);
    const { starts } = play;
    // The beats before a chord that begins inside a bar.
    if (tick < (starts[0] ?? 0)) return none;
    // The chord is the last one that has started; the pattern begins again with each.
    let chord = 0;
    while (chord + 1 < starts.length && (starts[chord + 1] ?? Infinity) <= tick) chord++;
    return {
      slot: strumGridVM(patternOf(preset, swingNow()), play.through ? tick : tick - (starts[chord] ?? 0)).current,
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
    // One that was deleted is let go.
    remember({ touch: true, started: true, saved: linkNow() });
    const saved = savedNow();
    if (saved !== null) core.played(saved);
  }

  /** The id of the saved item the drill on the page was opened from or saved as, while that is there. */
  function linkNow(): string | null {
    const { id } = drillNow();
    const link = remembered.find((r) => r.id === id)?.saved ?? null;
    const titles = deps.titles();
    // While the library is still being read, what was kept is believed.
    return link !== null && (titles.size === 0 || titles.has(link)) ? link : null;
  }

  /** That item, once the library has been read. */
  function linked(): MadeItem | null {
    const id = linkNow();
    return id === null ? null : (deps.made(id) ?? null);
  }

  /** The drill on the page comes from this saved item from now on, or from none. */
  function comesFrom(saved: string | null): void {
    const { id } = drillNow();
    if (remembered.some((r) => r.id === id && r.saved !== saved)) keepDrills(id, remembered.map((r) => (r.id === id ? { ...r, saved } : r)));
  }

  /** The tempo the speed trainer had climbed to when the drill on the page was stopped; `null` when there is none, and once another is set. */
  function reachedNow(): number | null {
    if (sounding.at !== "silent" || config().trainer === undefined) return null;
    const { id } = drillNow();
    const rec = remembered.find((r) => r.id === id);
    const to = rec?.reached ?? null;
    return rec !== undefined && to !== null && rec.tempo === core.tempo() && to > rec.tempo ? Math.round(to) : null;
  }

  /** What the screen shows of it. */
  function fromState(): PracticeState["from"] {
    const item = linked();
    if (item === null) return null;
    return memo("from", [item, deps.titles()], () => {
      const named = item.named === true;
      return { title: item.title, named, next: nextTitle(item.title) };
    });
  }

  /** The saved item the drill on the page is, by id: the one it comes from, or else one that is just like it. */
  function savedNow(): string | null {
    const link = linkNow();
    if (link !== null) return link;
    const now = keepable();
    return now === null || now === "view" || "ok" in now ? null : (deps.savedAs(now) ?? null);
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
    const was = { timing: song.timing, tempo: core.tempo() };
    strumFrom = from;
    deps.setTiming(id, timing);
    core.setTempo(timing.bpm);
    // Now, while the song is on the page: whoever ends the tapping may be about to leave it.
    remember();
    core.showToast(`Kept the timing of ${song.title}, at ${String(Math.round(timing.bpm))} bpm`, () => {
      deps.setTiming(id, was.timing);
      if (strumSong !== id) return Promise.resolve(OK);
      core.setTempo(was.tempo);
      restrum("fresh");
      return Promise.resolve(done());
    });
    return OK;
  }

  /** Ends what sounds, if anything: its minutes are logged and its audio stops. A song and a progression keep their place, and go on from the chord they were at. */
  function end(): void {
    keepTaps();
    const over = sounding;
    if (over.at === "strumming") strumFrom = strumPlace().chord ?? strumFrom;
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
    const { recipe, title } = made;
    if (recipe.kind === "progression") {
      return { kind: "scale", key: JSON.stringify({ ...recipe, bpm: 0 }), piece: made.piece, make: (bpm) => progressionPiece({ ...recipe, bpm }, title, drill.lens() ?? undefined) };
    }
    return { kind: "scale", key: exerciseKey(recipe), piece: made.piece, make: (bpm) => exercisePiece({ ...recipe, bpm }) };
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
    // The key that sounds changes a few times a lap and the slot of a pattern a few times a bar; the run is counted into the history by the minute.
    if (d.kind === "keys" || onChord() || countNow() !== (beat?.counting ?? null)) refreshBeat();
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

  const TRIADS_IN_INK = (): boolean => drill.triadShapes().length > 0;

  /** Chords and triads are held shapes, on their own pages and through the keys; a scale, an arpeggio or a lick is a run of notes. */
  function labelGroup(): LabelGroup {
    const type = kind === "keys" ? keysChoice.thing.kind : drill.current().choice.type;
    return type === "chord" || type === "triads" ? "chords" : "scales";
  }

  /** Whether the notes on the neck have fingers: an interval and the whole neck are not played from one hand position. */
  const fingered = (): boolean => kind === "keys" || drill.fingered();
  const labelsHere = (): LabelMode => fingerless(labelsIn(core.settings(), labelGroup()), fingered());

  /** What the colors on the neck of the drill on the page stand for, as {@link exerciseFrame} draws them. */
  function neckColors(): PracticeState["neckColors"] {
    if (kind !== "scale" && kind !== "keys") return null;
    const made = playable();
    if ("error" in made) return null;
    if (kind === "keys") return "key";
    if (TRIADS_IN_INK()) return !drill.triadsCompared() && labelsIn(core.settings(), "chords") === "finger" ? "finger" : "triad";
    return memo("neck colors", [made.piece, core.settings().colorBy], () => (colorsOf(made.piece) === "finger" ? "finger" : "role"));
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
      look: { depiction: settings.depiction, labels: kind === "keys" && keysChoice.thing.kind === "note" ? "note" : labelsHere(), colorBy: colorsOf(piece) },
      orientation: settings.orientation,
      handedness: settings.handedness,
      cut,
      nowMs,
      whole: true,
      ...(kind === "scale" && drill.room() > 0 ? shownFrets(piece) : {}),
      // All the keys are on one neck, which stays where it is.
      ...(kind === "keys" ? { keys: true, still: keyFrets(piece) } : {}),
    });
    // The scale is played on the neck that is on the page, which stays where it is while all of the drill is on it; else one as long follows the drill.
    const shownFrets = (piece: PreparedPiece): { still: FretWindow } | { frets: number } => {
      const { loFret, hiFret } = drill.viewport();
      // Triads stand for a bar each: the page of the neck turns with them (NeckMain), and does not slide between two pages.
      if (TRIADS_IN_INK()) return { still: { loFret, hiFret } };
      const inView = piece.resolved.every((span) => span.every((m) => m.tier === "dimmed" || (m.fret >= loFret && m.fret <= hiFret)));
      return inView ? { still: { loFret, hiFret } } : { frets: hiFret - loFret + 1 };
    };
    // Before the first note and at rest nothing sounds: the picture of a moment just before it, where it is next.
    const before = (piece: PreparedPiece): FretboardFrame =>
      frameMemo("before", [piece, settings.lookahead], () => withNextKey(piece, frameAt(piece.timeline, piece.track, piece.resolved, -1, { lookahead: settings.lookahead })));
    const d = deckNow();
    if (d !== undefined) {
      const s = d.runtime.getSnapshot();
      return frameMemo("playing", [d, s, settings, cut, drill.room(), drill.viewport().loFret], () =>
        pictureOf(
          {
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
      counting: countNow(),
      tempo: sounding.at === "strumming" ? strumTempo(sounding.play) : d !== undefined ? d.tempo : click !== null ? trainerTempo(cfg, bar) : core.tempo(),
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
    const slid = exercise.slides === true && l.lens.position?.system !== "diagonal" ? { ...exercise, slides: false } : exercise;
    const settings = l.lens.scale !== undefined && deps.rootToRoot?.(l.lens.scale) === true ? { ...slid, rootToRoot: true } : slid;
    return { kind: "exercise", lens: l.lens, settings, bpm: core.tempo(), tuning, capo };
  };

  type ExerciseView = PracticeState["exercise"];

  interface ExerciseMade {
    recipe: ExerciseRecipe | ProgressionRecipe;
    title: string;
    piece: PreparedPiece;
    state: ExerciseView;
  }

  /** The triads on view as a progression, one after the other up the neck, a bar each; or the chord on view in the shape and the pattern that are picked. `null` for another lens. */
  function struckRecipe(): ProgressionRecipe | null {
    const one = drill.chordShape();
    const shapes = one === null ? drill.triadsPlayed().shapes : [one];
    const [first] = shapes;
    if (first === undefined) return null;
    return progressionRecipe(
      homeKey(first.chord),
      shapes.map(({ chord }) => ({ chord, bars: one === null ? 1 : CHORD_BARS })),
      shapes.map(({ chord, voicing }) => ({ chord, options: [voicing], pick: 0 })),
      { patternId: one === null ? EVERY_BEAT : chordPattern.id, bpm: core.tempo() },
      core.instrument(),
      true,
    );
  }

  function currentExercise(): ExerciseMade | { error: Extract<Outcome, { ok: false }>; state: ExerciseView } {
    const l = drill.exerciseLens(connect);
    return memo("exercise", [l.ok ? drill.lens() : null, drill.current().choice, drill.current().key, exercise, connect, core.tempo(), core.instrument(), drill.triadsPlayed(), drill.chordShape(), chordPattern], () => {
      const lensTitle = drill.title(connect);
      // The two settings that only one kind of shape has.
      const system = drill.lens()?.position?.system;
      const shape = system === "diagonal" || system === "blues" ? system : null;
      const none = { lensTitle, shape, connected: connect, choice: exercise, summary: null, preview: null };
      const struck = struckRecipe();
      if (struck !== null) {
        const made = progressionPiece(struck, lensTitle, drill.lens() ?? undefined);
        if (!made.ok) return { error: refuse(made.reason, made.message), state: { ...none, error: made.message } };
        const { timeline } = made.value;
        const summary = { title: lensTitle, pattern: exercise.pattern, rhythm: exercise.rhythm, direction: exercise.direction, bpm: struck.bpm, noteCount: timeline.events.length, bars: timeline.bars.length };
        return { recipe: struck, title: lensTitle, piece: made.value, state: { ...none, summary, error: null } };
      }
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
    const { thing, order, start } = keysChoice;
    return { kind: "drill", thing, order, start, mode: minorThird(thing) ? "aeolian" : "ionian", bpm, tuning, capo };
  };

  /** The drill as made at `bpm`: at the tempo that is set for what the page shows, and at the fastest of a run for what sounds. */
  const keysMade = (bpm: number = core.tempo()): Made<Drilled> =>
    memo(bpm === core.tempo() ? "keys" : "keys, trained", [keysChoice, bpm, core.instrument()], () => drillMade(keysRecipe(bpm)));

  /** The positions of the chosen scale in the first key, as the player names them. */
  function keysPositions(thing: DrillThing, start: NoteName): readonly Option<string>[] {
    if (thing.kind !== "scale" || !Object.hasOwn(SCALES, thing.scale)) return [];
    const found = positions(core.instrument(), start, thing.scale, thing.system);
    return found.ok ? [{ value: UP, label: "All, up the neck" }, ...found.value.map((p) => ({ value: p.id, label: p.label }))] : [];
  }

  /** The ways this scale is cut into positions on this neck. */
  const keysSystems = (scale: ScaleId): readonly Option<DrillSystem>[] => KEYS_SYSTEMS.filter((s) => positions(core.instrument(), FIRST_KEY.tonic, scale, s.value).ok);
  /** A scale that is not cut the way asked for, in the first way it is; one that is not cut at all gives way to the first scale. */
  function playableThing(thing: DrillThing, start: NoteName): DrillThing {
    if (thing.kind === "chord") return hasShape(core.instrument(), thing.quality, thing.shape) ? thing : { ...thing, quality: "maj" };
    if (thing.kind === "note" && thing.string !== undefined && core.instrument().tuning[thing.string - 1] === undefined) return { kind: "note", pace: thing.pace };
    if (thing.kind !== "scale") return thing;
    const ways = keysSystems(thing.scale);
    if (ways[0] === undefined) return FIRST_THINGS.scale;
    const cut = ways.some((w) => w.value === thing.system) ? thing : { ...thing, system: ways[0].value };
    // In another system it has other positions: the same number, or the first, is kept.
    const list = keysPositions(cut, start);
    return list.some((p) => p.value === cut.position) ? cut : { ...cut, position: list[0]?.value ?? cut.position };
  }
  /** The scales that have positions at all: the others cannot be moved through the keys. */
  const keysScales = (): readonly Option<ScaleId>[] => memo("keys scales", [core.instrument()], () => SCALE_OPTIONS.filter((s) => keysSystems(s.value).length > 0));

  /** The kinds of chord that can be moved through the keys in this shape. */
  const keysChords = (shape: DrillChordShape): KeysState["chords"] =>
    memo("keys chords", [shape, core.instrument()], () => QUALITIES.filter((q) => hasShape(core.instrument(), q.value, shape)));

  function keysState(): KeysState {
    const made = keysMade();
    return memo("keys state", [keysChoice, made, lastThings, core.instrument()], () => ({
      choice: keysChoice,
      roots: TONICS,
      chords: keysChords(keysChoice.thing.kind === "chord" ? keysChoice.thing.shape : "near"),
      arpeggios: ARPEGGIOS,
      scales: keysScales(),
      systems: keysChoice.thing.kind === "scale" ? keysSystems(keysChoice.thing.scale) : [],
      turns: keysChoice.thing.kind === "chord" && keysChoice.thing.shape !== "near" ? TURNS[keysChoice.thing.shape].map((q) => QUALITIES.find((o) => o.value === q)?.label ?? q) : [],
      strings: stringNames(core.instrument()).map(({ value, label }) => ({ value: String(value), label })),
      last: lastThings,
      positions: keysPositions(keysChoice.thing, keysChoice.start),
      names: made.ok ? made.value.keys : [],
      diagrams: made.ok ? made.value.diagrams : [],
      where: made.ok ? made.value.where : [],
      error: made.ok ? null : made.message,
    }));
  }

  // -------------------------------------------------------------------------
  // The drill on the page

  const gridOf = (): PracticeState["strumming"]["grid"] => memo("grid", [patternNow()], () => strumGridVM(patternOf(patternNow()), null));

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
        const chords = strumChords();
        title = chords.title;
        id = chords.song !== null ? songDrill(chords.song.id) : strumProgressionId === OWN ? `strum:${OWN}` : `strum:${strumProgressionId}:${noteText(strumOwnKey.tonic)}:${strumOwnKey.mode}`;
        const { made } = strumProgression();
        if (made.ok) lapBars = Math.max(1, made.value.timeline.bars.length);
        problem = gridOf().slots.length === 0 ? "This pattern could not be read. Choose another from the list." : made.ok ? null : made.message;
        break;
      }
      case "keys": {
        const made = keysMade();
        title = made.ok ? made.value.title : drillTitle(keysRecipe(core.tempo()));
        id = `keys:${title}`;
        lapBars = made.ok ? Math.max(1, made.value.piece.timeline.bars.length) : 12;
        problem = made.ok ? null : made.message;
        break;
      }
      default: {
        const beat = drumBeat();
        title = beat === undefined ? "Just a click" : `${beat.name} drums`;
        id = CLICK;
      }
    }
    return memo("drill", [kind, id, title, lapBars, problem], () => ({ kind, id, title, lapBars, problem }));
  }

  // -------------------------------------------------------------------------
  // What each drill remembers of itself

  /** How the Progressions page is set up. */
  const pageOf = (): Record<string, unknown> => ({
    pattern: preset.id,
    progression: strumProgressionId,
    song: strumSong,
    key: strumOwnKey,
    shapes: strumShapes,
    ...(strumProgressionId === OWN ? { own: writeOwn(own) } : {}),
  });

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
        return { v: 2, ...pageOf() };
      case "keys":
        return { thing: keysChoice.thing, order: keysChoice.order, start: keysChoice.start };
      default: {
        const c = config();
        return { beats: c.beatsPerBar, subdivision: c.subdivision, swing: c.swing, levels: c.levels, silentBars: c.silentBars ?? null, timerSeconds: c.timerSeconds ?? null, drums: clickDrums };
      }
    }
  }

  /** Puts the lens of a drill on the neck. The blues boxes run together are a choice of the drill, and the neck opens on the first of them. */
  function showDrillLens(lens: Lens, neck?: NeckSetup): void {
    connect = lens.position?.id === ALL_BOXES;
    drill.showLens(lens, neck);
  }

  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

  /** Sets up the drill of `rec` as it was left. What cannot be read is left as it is: a device's text is never believed without a look. */
  function applyData(rec: RememberedDrill, view = true): void {
    const { data } = rec;
    if (rec.kind === "scale") {
      if (typeof data !== "string" || data === "") return;
      const plain = drill.lens() ?? plainLens(drill.current().key);
      const { state, warnings } = decodeState(data, appState(plain));
      if (!warnings.every((w) => w.code === "invalid-field")) return;
      if (view) showDrillLens(state.lens);
      else connect = state.lens.position?.id === ALL_BOXES;
      exercise = state.exercise ?? exercise;
      return;
    }
    if (!isObject(data)) return;
    if (rec.kind === "strumming") {
      // From before the usual pattern was another one: nobody chose what it was then.
      preset = data.v !== 2 && data.pattern === USUAL_ONCE && rec.saved === null ? picked : (patternById(data.pattern) ?? preset);
      strumFrom = 0;
      strumSong = typeof data.song === "string" ? data.song : null;
      lastSong = strumSong ?? lastSong;
      // That of a song says what the progression was set to as well, but each has a page of its own.
      if (strumSong === null) {
        if (data.progression === OWN) {
          // Its chords are the ones it has now: there is one of it.
          strumProgressionId = OWN;
          strumOwnKey = own.key;
        } else {
          if (PROGRESSION_PRESETS.some((p) => p.id === data.progression)) strumProgressionId = String(data.progression);
          strumOwnKey = readKey(data.key) ?? strumOwnKey;
        }
      }
      // A drill kept before there was a choice was played in open chords.
      strumShapes = readShapes(data.shapes) ?? FIRST_SHAPES;
      keepStrum();
      return;
    }
    if (rec.kind === "keys") {
      const thing = drillThingOf(data.thing);
      // A drill kept while it still had bars to a key is from before this was the cycle 4 routine, which starts on C.
      const start = "bars" in data ? CYCLE_START : readNote(data.start);
      const order = ORDERS.find((o) => o === data.order);
      if (thing === undefined || start === undefined || order === undefined) return;
      const playable = playableThing(thing, start);
      keysChoice = { thing: playable, order, start };
      lastThings = { ...lastThings, [playable.kind]: playable };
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
    clickDrums = readDrums(data.drums);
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
  function remember(patch: { touch?: boolean; started?: boolean; reached?: number | null; saved?: string | null } = {}): void {
    // The song that was left on the page is still on its way from the storage: what stands there now is not what was left.
    if (kind === "strumming" && strumSong !== null && deps.song(strumSong) === undefined) return;
    const d = drillNow();
    const before = remembered.find((r) => r.id === d.id);
    const tempo = core.tempo();
    const trainer = config().trainer ?? null;
    const data = dataOf();
    const set = JSON.stringify([tempo, trainer, data]);
    const asked = patch.touch === true || patch.started === true || patch.reached !== undefined || patch.saved !== undefined;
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
      saved: patch.saved !== undefined ? patch.saved : (before?.saved ?? null),
    };
    // Of the drills that were only looked at, the last of each page is enough: they must not push out those that were practiced.
    const looked = new Set<Topic | null>();
    const next = [rec, ...remembered.filter((r) => r.id !== d.id)]
      .sort((a, b) => b.at - a.at)
      .filter((r) => {
        if (r.started || r === rec) return true;
        const topic = topicOf(r);
        const first = !looked.has(topic) && topic !== topicOf(rec);
        looked.add(topic);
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
    pace(rec.tempo, rec.trainer);
  }

  function pace(tempo: number, trainer: SpeedTrainer | null): void {
    metronomeInput = { ...metronomeInput, ...(trainer === null ? {} : { trainer }) };
    if (trainer === null) delete metronomeInput.trainer;
    metronome.update(config(), metronomeDrums());
    core.setTempo(tempo);
  }

  /** Whether what a drill is made of is there: a song, or the item it was saved as, may have been taken out of the library. */
  const stillThere = ({ id, saved }: RememberedDrill): boolean =>
    (!id.startsWith(songDrill("")) || deps.titles().has(id.slice(songDrill("").length))) && (saved === null || deps.titles().has(saved));
  /** One that was saved goes by the name it was given. */
  const nameOf = ({ saved, title }: RememberedDrill): string => (saved === null ? undefined : deps.titles().get(saved)) ?? title;
  const recentRow = (r: RememberedDrill): RecentDrill => ({ id: r.id, kind: r.kind, title: nameOf(r), tempo: r.reached ?? r.tempo });

  /** The drills to pick up again: those that have sounded, the one on the page left out, most recent first. */
  function recentOf(): readonly RecentDrill[] {
    const here = drillNow().id;
    return memo("recent", [remembered, here, deps.titles()], () =>
      remembered
        .filter((r) => r.started && r.id !== here && stillThere(r))
        .sort((a, b) => b.at - a.at)
        .slice(0, RECENT_SHOWN)
        .map(recentRow),
    );
  }

  /** The page of the drill that is set up. */
  function topicNow(): Topic {
    if (kind === "scale") return TOPIC_OF[drill.current().choice.type];
    if (kind !== "strumming") return kind === "keys" ? "keys" : "metronome";
    // While the library is still being read, the song that was left is on its way.
    return strumSong !== null && deps.song(strumSong) !== null ? "songs" : "progressions";
  }

  /** The page of a drill that was practiced; `null` when it cannot be read any more. */
  function topicOf(rec: RememberedDrill): Topic | null {
    const known = topics.get(rec);
    if (known !== undefined) return known;
    const read = (): Topic | null => {
      if (rec.kind === "keys") return "keys";
      if (rec.kind === "click") return "metronome";
      if (rec.kind === "strumming") return rec.id.startsWith(songDrill("")) ? "songs" : "progressions";
      if (typeof rec.data !== "string" || rec.data === "") return null;
      const plain = plainLens(drill.current().key);
      return TOPIC_OF[choiceOf(decodeState(rec.data, appState(plain)).state.lens).type];
    };
    const topic = read();
    topics.set(rec, topic);
    return topic;
  }
  const topics = new WeakMap<RememberedDrill, Topic | null>();

  /** The drill that was last on a page. */
  const lastOn = (topic: Topic): RememberedDrill | undefined => remembered.filter((r) => topicOf(r) === topic).sort((a, b) => b.at - a.at)[0];

  /** The songs that were practiced, by id, the last one first. */
  const songsPracticed = (): string[] =>
    remembered.filter((r) => r.started && r.id.startsWith(songDrill(""))).sort((a, b) => b.at - a.at).map((r) => r.id.slice(songDrill("").length));

  /** What the page all of them start from says of the drills that were practiced. */
  function hubOf(): PracticeState["hub"] {
    const titles = deps.titles();
    return memo("hub", [remembered, titles], () => {
      const recent: RecentDrill[] = [];
      const last: Partial<Record<Topic, RecentDrill>> = {};
      for (const r of [...remembered].filter((x) => x.started && stillThere(x)).sort((a, b) => b.at - a.at)) {
        const row = recentRow(r);
        if (recent.length < HUB_SHOWN) recent.push(row);
        const topic = topicOf(r);
        if (topic !== null) last[topic] ??= row;
      }
      return { recent, last };
    });
  }

  // -------------------------------------------------------------------------
  // The history the app writes by itself

  /** The tempo of the click drill in force, with its speed trainer. */
  function clickTempo(): number {
    const c = config();
    return Math.round(c.trainer === undefined ? c.bpm : trainerTempo(c, metronome.bar));
  }

  /** The tempo in force for whatever sounds: the trainer's step, or the tempo that is set. */
  function tempoInForce(): number {
    switch (sounding.at) {
      case "silent":
        return core.tempo();
      case "click":
        return clickTempo();
      case "strumming":
        return Math.round(strumTempo(sounding.play));
      case "exercise":
        return Math.round(sounding.deck.tempo);
    }
  }

  /** A count of minutes from now, for the drill on the page. */
  function newRun(): Run {
    const d = drillNow();
    return { drill: d.id, title: d.title, focus: d.kind === "strumming" && strumSong !== null ? "Songs" : FOCUS[d.kind], at: core.deps.clock.perfNow(), from: core.tempo(), counted: 0, lastTo: null, date: null, entry: null };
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

  const logSong = (id: string, title: string, minutes: number, bpm: number): void => logMinutes(songDrill(id), title, "Songs", minutes, bpm);
  const logJam = (title: string, minutes: number, bpm: number): void => logMinutes(`jam:${title}`, title, "Jam", minutes, bpm);
  const logLick = (title: string, minutes: number, bpm: number): void => logMinutes(`lick:${title}`, title, "Licks", minutes, bpm);
  const logTechnique = (title: string, minutes: number, bpm: number): void => logMinutes(`technique:${title}`, title, "Technique", minutes, bpm);

  function logMinutes(drill: string, title: string, focus: string, minutes: number, bpm: number): void {
    const date = core.today();
    const found = entries.find((e) => e.drill === drill && e.date === date && !e.byHand);
    const entry: LoggedEntry =
      found === undefined ? { id: core.deps.newId(), drill, date, title, focus, minutes, from: bpm, to: bpm, byHand: false } : { ...found, minutes: found.minutes + minutes, to: bpm };
    keepEntries(found === undefined ? [...entries, entry] : entries.map((e) => (e === found ? entry : e)));
    core.updateProfile((p) => ({ ...p, practice: addSession(p.practice, date, minutes, entry.focus) }));
    view.refresh();
  }

  /** The minutes so far of what sounds. */
  function commitRun(): void {
    if (sounding.at !== "silent") commit(sounding.run, false, tempoInForce);
  }

  /** The song an entry is about, by its id in the library. */
  const songOf = (e: LoggedEntry): string | null => (e.drill?.startsWith(songDrill("")) === true ? e.drill.slice(songDrill("").length) : null);
  /** The drill an entry is about, if it is still remembered. */
  const drillOf = (e: LoggedEntry): RememberedDrill | undefined => remembered.find((r) => r.id === e.drill && r.started && stillThere(r));
  /** What was practiced by the name it has now, and whether it is there to open. */
  function practiced(e: LoggedEntry): { title: string; opens: boolean } {
    const song = songOf(e);
    if (song !== null) return { title: deps.titles().get(song) ?? e.title, opens: deps.titles().has(song) };
    const rec = drillOf(e);
    return { title: rec === undefined ? e.title : nameOf(rec), opens: rec !== undefined };
  }

  const historyOf = (): readonly HistoryEntry[] =>
    memo("history", [entries, remembered, deps.titles()], () =>
      [...entries]
        .reverse()
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        .map((e) => ({ id: e.id, date: e.date, ...practiced(e), minutes: e.minutes, from: e.from, to: e.to, byHand: e.byHand })),
    );

  const temposOf = (): readonly TempoLine[] =>
    memo("tempos", [entries, remembered, deps.titles()], () => {
      const byDrill = new Map<string, { last: LoggedEntry; tempos: number[] }>();
      for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
        if (e.drill === null || e.drill === CLICK || e.to === null) continue;
        byDrill.set(e.drill, { last: e, tempos: [...(byDrill.get(e.drill)?.tempos ?? []), e.to] });
      }
      return [...byDrill.values()]
        .reverse()
        .sort((a, b) => b.last.date.localeCompare(a.last.date))
        .map(({ last, tempos }) => ({ entry: last.id, ...practiced(last), tempos, last: last.date }));
    });

  // -------------------------------------------------------------------------
  // State

  function build(): PracticeState {
    const cfg = config();
    const { items, practice: log } = core.profile();
    const today = core.today();
    const clicking = sounding.at === "click";
    const strummed = sounding.at === "strumming";
    const grid = gridOf();
    const patterns = memo("patterns", [items], () =>
      PRESETS.map((p) => ({ id: p.id, name: p.name, level: p.level, done: Object.hasOwn(items, strumKey(p.id)), meter: p.meter.join("/"), slotsPerBeat: p.slotsPerBeat, slots: strumGridVM(patternOf(p), null).slots })),
    );
    const pattern = patternNow().id;
    const progression = progressionState();
    return {
      playing: sounding.at === "silent" ? null : sounding.at === "exercise" ? sounding.deck.kind : sounding.at,
      message: message ?? core.borrowedNote(),
      messageField,
      tempo: core.tempo(),
      reached: reachedNow(),
      drill: drillNow(),
      neckColors: neckColors(),
      labelGroup: labelGroup(),
      fingered: fingered(),
      recent: recentOf(),
      topic: topicNow(),
      kept: keptState(),
      from: fromState(),
      hub: hubOf(),
      songs: deps.sheets(),
      countIn: core.settings().countIn > 0,
      countInBars: core.settings().countIn,
      click: clickNow(),
      metronome: memo("metronome state", [cfg, metronomeInput, clicking, clickDrums], () => ({
        running: clicking,
        beatsPerBar: cfg.beatsPerBar,
        subdivision: cfg.subdivision,
        swing: cfg.swing,
        levels: cfg.levels,
        trainer: cfg.trainer ?? null,
        silentBars: cfg.silentBars ?? null,
        drums: { beat: drumBeat()?.id ?? null, beats: drumBeats(cfg.beatsPerBar).map((g) => ({ value: g.id, label: g.name })), click: clickDrums.click },
        timerSeconds: cfg.timerSeconds ?? null,
      })),
      exercise: currentExercise().state,
      keys: keysState(),
      strumming: memo("strumming", [pattern, patterns, grid, strummed, progression, band], () => ({
        band: {
          beat: beatFor(band, preset)?.id ?? "",
          beats: beatsFor(preset).map((g) => ({ value: g.id, label: g.name })),
          parts: BAND_PARTS.map((p) => ({ ...p, ...band[p.part] })),
        },
        patternId: pattern,
        patterns,
        grid,
        sounding: strummed,
        progression,
      })),
      log: memo("log", [log, today], () => practiceLogVM(log, today, HEATMAP_WEEKS)),
      history: historyOf(),
      days: memo("days", [log.days], () => Object.fromEntries(Object.entries(log.days).map(([date, d]) => [date, d.minutes]))),
      today,
      tempos: temposOf(),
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

  /** A strumming change reaches what sounds: at its next bar line, unless it is said otherwise. */
  function restrum(going: Going = "bar"): void {
    replayStrum(going);
    refreshBeat();
  }

  /** Another band. The levels are heard at once, and a beat, or the first and the last to play along, at the next bar line. */
  function changeBand(next: Band): void {
    const was = [bandPlays(band), beatFor(band, preset)?.id, clickNow()];
    band = next;
    keepStrum();
    if (sounding.at === "strumming" && strumSong === null) {
      audio().sink.setMix(mixOf(band));
      const now = [bandPlays(band), beatFor(band, preset)?.id, clickNow()];
      if (now.some((x, i) => x !== was[i])) restrum();
    }
    done();
  }

  /**
   * Goes to the drill that `set` sets up. What sounds ends. A drill that has been practiced brings its own tempo, speed
   * trainer and shapes back; one that has not keeps the tempo.
   */
  function goTo(set: () => void): { ok: true } {
    remember();
    end();
    set();
    return arrive();
  }

  /** The drill on the page is another one: it gets what it was practiced with. */
  function arrive(): { ok: true } {
    const rec = remembered.find((r) => r.id === drillNow().id);
    // The neck is there already, as it was left.
    if (rec !== undefined) show(rec, false);
    else remember({ touch: true });
    return done();
  }

  /** What sounds goes on from this tick. Going back is not another pass. */
  function goOnFrom(d: Deck, tick: number): void {
    d.last = tick;
    cut++;
    d.runtime.seek({ kind: "tick", tick });
    frames.emit();
  }

  /** The Scales or the Progressions page, opened for the first time in a session: on what it always opens on, at the tempo it was last practiced at. */
  function openFirst(topic: "scales" | "progressions"): void {
    goTo(() => setFirst(topic));
    if (topic === "scales") return;
    comesFrom(null);
    // As it was practiced last it may have been further up the neck: that is chosen again.
    strumShapes = FIRST_SHAPES;
    keepStrum();
    view.refresh();
  }

  function setFirst(topic: "scales" | "progressions"): void {
    unopened.delete(topic);
    if (topic === "scales") {
      kind = "scale";
      connect = false;
      drill.showLens(FIRST_SCALE);
      return;
    }
    kind = "strumming";
    strumSong = null;
    strumFrom = 0;
    strumProgressionId = FIRST_PROGRESSION.id;
    strumOwnKey = FIRST_PROGRESSION.key;
    strumShapes = FIRST_SHAPES;
    // Not in the meter of a song that was played before.
    if (preset.meter[0] !== 4) preset = picked;
    keepStrum();
  }

  type Keepable = Pick<MadeItem, "kind" | "title" | "recipe" | "setup">;

  /**
   * What Save would keep of the page: the drill with its tempo, its tuning and all that is chosen for it; "view" for what
   * is on the neck where no drill is made of it (an interval); `null` where there is nothing to keep, on the Metronome and
   * in a song, which is among the songs already.
   */
  function keepable(): Keepable | "view" | Extract<Outcome, { ok: false }> | null {
    const { trainer } = config();
    const paced = trainer === undefined ? {} : { trainer };
    switch (kind) {
      case "strumming": {
        if (strumSong !== null) return null;
        const { recipe, made } = strumProgression();
        if (recipe === null || !made.ok) return made.ok ? refuse("no-progression", "Choose a progression to strum first.") : made;
        return { kind: "progression", title: strumChords().title, recipe: { ...withBand(recipe), page: pageOf() }, setup: paced };
      }
      case "keys": {
        const keys = keysMade();
        return keys.ok ? { kind: "exercise", title: keys.value.title, recipe: keysRecipe(core.tempo()), setup: paced } : keys;
      }
      case "scale": {
        const made = currentExercise();
        // A view that cannot be kept says why when Save is pressed.
        if ("error" in made) return "view";
        if (made.recipe.kind === "exercise") return { kind: "exercise", title: made.title, recipe: made.recipe, setup: paced };
        const lens = drill.lens();
        const pattern = drill.chordShape() === null ? {} : { pattern: chordPattern.id };
        return { kind: "progression", title: made.title, recipe: made.recipe, setup: { ...paced, ...(lens === null ? {} : { lens }), neck: drill.setup(), ...pattern } };
      }
      default:
        return null;
    }
  }

  /** The page as a sheet to print, or why it has none. */
  function sheetNow(): Omit<LessonSheet, "date"> | Extract<Outcome, { ok: false }> {
    const inst = core.instrument();
    const tempo = `${String(core.tempo())} bpm`;
    const strumFact = `Strumming: ${patternNow().name}`;
    const long = patternOf(patternNow()).bars.length;
    switch (kind) {
      case "strumming": {
        if (strumSong !== null) return refuse("nothing-to-print", "A song has no sheet to print.");
        const { made } = strumProgression();
        if (!made.ok) return refuse(made.reason, made.message);
        const c = strumChords();
        const boxes = progressionBoxes(boxesOf(c));
        return {
          title: c.title,
          facts: [tempo, strumFact, ...tuningFacts(inst)],
          parts: [...(boxes.length === 0 ? [] : [{ kind: "boxes", heading: "Chords", boxes } as const]), { kind: "bars", heading: "Progression", bars: barsToStrum(c.shown, gridOf(), long) }],
        };
      }
      case "keys": {
        const keys = keysMade();
        if (!keys.ok) return refuse(keys.reason, keys.message);
        return { title: keys.value.title, facts: [tempo, ...paceFact(keysChoice.thing), ...tuningFacts(inst)], parts: keysParts(keys.value, sheetStrings(inst)) };
      }
      case "scale": {
        const e = drill.getState();
        const parts: SheetPart[] = neckParts(e, inst);
        const facts = [...noteFacts(e), ...tuningFacts(inst)];
        const title = drill.title(connect);
        const shape = drill.chordShape();
        if (shape !== null) {
          if (e.chordView === "chart") return { title: `${e.rootRow.find((r) => r.on)?.label ?? ""} chords, every type`, facts, parts };
          const name = chordText(shape.chord);
          return { title, facts: [tempo, strumFact, ...facts], parts: [...parts, { kind: "bars", heading: "To strum", bars: barsToStrum([{ name, numeral: "", bars: long }], gridOf(), long) }] };
        }
        const made = currentExercise();
        // An interval has no drill of its own, and the triads are played as their boxes stand.
        if ("error" in made || made.recipe.kind !== "exercise") return { title, facts, parts };
        const { settings } = made.recipe;
        const how = `${/: ([^:]+)$/.exec(made.title)?.[1] ?? "Straight"}, ${settings.direction === "up-down" ? "up and down" : settings.direction}`;
        const pace = `${String(NOTES_TO_A_BEAT[settings.rhythm])} notes to a beat`;
        return { title, facts: [tempo, how, pace, ...facts], parts: [...parts, { kind: "tab", heading: "Tab", timeline: made.piece.timeline, strings: sheetStrings(inst), marks: [] }] };
      }
      default:
        return refuse("nothing-to-print", "The metronome has nothing to print.");
    }
  }

  function keptState(): PracticeState["kept"] {
    const now = keepable();
    if (now === null) return null;
    if (now === "view") return drill.viewSaved() ? "saved" : "open";
    if ("ok" in now) return "held";
    const from = linked();
    if (from !== null) return deps.isAs(from, now) ? "saved" : "open";
    return deps.savedAs(now) === undefined ? "open" : "saved";
  }

  /** The title with a number after it that no other has yet: "Slow blues 2". */
  function nextTitle(title: string): string {
    const taken = new Set(deps.titles().values());
    const base = title.replace(/ \d{1,2}$/, "");
    let n = 2;
    while (taken.has(`${base} ${String(n)}`)) n++;
    return `${base} ${String(n)}`;
  }

  /** What was saved before a name of the player's was told from one of the app's: another title than the app gives it is a name. The page is as it was saved. */
  function seeName(id: string): void {
    const item = deps.made(id);
    const now = keepable();
    if (item === undefined || item.named === true || now === null || now === "view" || "ok" in now) return;
    if (item.title !== now.title && item.title !== `${now.title}, ${String(item.recipe.bpm)} bpm`) deps.update({ ...item, named: true });
  }

  /** The title, and the tempo with it where something else than the item `but` has that name. */
  function freeTitle(title: string, bpm: number, but?: string): string {
    const taken = new Set([...deps.titles()].flatMap(([id, t]) => (id === but ? [] : [t])));
    return taken.has(title) ? `${title}, ${String(bpm)} bpm` : title;
  }

  function openProgression({ id: saved, title, setup }: MadeItem, recipe: ProgressionRecipe): Outcome {
    const page = recipe.page ?? {};
    // Saved before the page was kept with it: its chords, in the shapes that come by themselves.
    const slots = recipe.chords.flatMap(({ name, bars }) => {
      const chord = chordOf(name);
      return chord === undefined ? [] : [{ chord, bars, voicing: null }];
    });
    const common = PROGRESSION_PRESETS.find((x) => x.id === page.progression);
    const next = common !== undefined ? own : (readOwn(page.own) ?? { key: recipe.key, slots: joined(slots) });
    if (common === undefined && next.slots.length === 0) return refuse("no-chords", "The chords of this progression could not be read.");
    const had = { own, shapes: strumShapes, from: remembered.find((r) => r.id === `strum:${OWN}`)?.saved ?? null };
    unopened.delete("progressions");
    drill.tuneAs(recipe);
    goTo(() => {
      kind = "strumming";
      strumSong = null;
      own = next;
      strumProgressionId = common?.id ?? OWN;
      strumOwnKey = common === undefined ? next.key : recipe.key;
    });
    // After what the page remembers of a progression with the same name.
    strumFrom = 0;
    strumShapes = readShapes(page.shapes) ?? FIRST_SHAPES;
    preset = patternById(recipe.patternId) ?? preset;
    band = recipe.band ?? NO_BAND;
    // One from before the speed trainer was kept with it leaves the trainer as it is.
    if (setup === undefined) core.setTempo(recipe.bpm);
    else pace(recipe.bpm, setup.trainer ?? null);
    keepStrum();
    remember({ touch: true, saved });
    seeName(saved);
    refreshBeat();
    // There is one progression of the player's own: the chords that were there can be had back.
    if (had.own.slots.length > 0 && JSON.stringify(writeOwn(had.own)) !== JSON.stringify(writeOwn(own))) {
      core.showToast(`Opened ${title}. It takes the place of the chords you had`, () => putBack({ id: OWN, key: had.own.key, own: had.own, shapes: had.shapes, from: had.from }, "fresh"));
    }
    return done();
  }

  function openExercise({ id: saved, recipe, setup }: MadeItem): Outcome | null {
    const lens = recipe.kind === "exercise" ? recipe.lens : setup?.lens;
    if (recipe.kind !== "drill" && lens === undefined) return null;
    remember();
    end();
    drill.tuneAs(recipe);
    if (recipe.kind === "drill") {
      kind = "keys";
      const thing = playableThing(recipe.thing, recipe.start);
      keysChoice = { thing, order: recipe.order, start: recipe.start };
      lastThings = { ...lastThings, [thing.kind]: thing };
    } else if (lens !== undefined) {
      kind = "scale";
      showDrillLens(lens, setup?.neck);
      if (recipe.kind === "exercise") exercise = recipe.settings;
      chordPattern = patternById(setup?.pattern) ?? chordPattern;
      keepStrum();
    }
    pace(recipe.bpm, setup?.trainer ?? null);
    unopened.delete(topicNow());
    remember({ touch: true, saved });
    seeName(saved);
    return done();
  }

  function openSong(id: string): Outcome {
    const song = deps.song(id);
    if (!song) return refuse("not-found", "That song is no longer in your songs.");
    // One that was not practiced yet starts at the tempo it was tapped at.
    const fresh = !remembered.some((r) => r.id === songDrill(id));
    return goTo(() => {
      kind = "strumming";
      strumSong = id;
      lastSong = id;
      strumFrom = 0;
      if (!fresh) return;
      // A sample says what it is strummed in; most other songs are in four.
      preset = patternById(song.opening?.pattern) ?? picked;
      const bpm = song.timing?.bpm ?? song.opening?.bpm;
      if (bpm !== undefined) core.setTempo(bpm);
    });
  }

  function openSongAt(id: string, bar: number, bpm: number): Outcome {
    const r = openSong(id);
    if (!r.ok) return r;
    // The chord that begins in the bar, or the one that is held into it.
    strumFrom = chordOfBar(barsOfChords().of, bar);
    core.setTempo(bpm);
    return done();
  }

  /** The song on the page in the player: at the chord it is at, and as fast as here. The full speed is the song's own where it is known and this is no faster. */
  function songInPlayer(): Outcome {
    end();
    // Read now: the taps that were kept may have changed it.
    const song = songNow();
    if (song === null) return refused("no-song", "Open a song first.");
    const { fullBpm, sections } = songState(song);
    const bpm = core.tempo();
    const full = fullBpm !== null && bpm <= fullBpm && bpm >= fullBpm * MIN_SPEED ? fullBpm : bpm;
    const { made } = strumProgression(full);
    if (!made.ok) return refused(made.reason, made.message);
    const { of } = barsOfChords();
    deps.play({
      itemId: null,
      kind: "progression",
      title: song.title,
      artist: song.artist,
      piece: made.value,
      song: null,
      sheet: { id: song.id, sections: partsByBar(sections, of).map(({ name, bar }) => ({ name, bar })) },
      at: { bar: of[strumFrom] ?? 1, speed: bpm / full },
    });
    return done();
  }

  const appState = (lens: AppState["lens"]): AppState => {
    const { tuning, capo } = core.settings();
    return { screen: "practice", key: lens.key, tuning, capo, lens, exercise, strumPattern: patternNow().text, bpm: core.tempo() };
  };

  const commands: PracticeCommands = {
    setStrumKey(tonic, mode) {
      const had = strumOwnKey;
      // The other mode has its own usual name for some keys: Db major, C# minor.
      if (mode !== had.mode) tonic = usualRoot(pc(tonic), minorScale(mode)).note;
      if (tonic.letter === had.tonic.letter && tonic.accidental === had.tonic.accidental && mode === had.mode) return;
      const from = linked();
      const was = { id: strumProgressionId, key: had, own, shapes: strumShapes, from: from?.id ?? null };
      const { pin } = strumChords().how;
      strumOwnKey = { tonic, mode };
      if (strumProgressionId === OWN) own = inKey(own, strumOwnKey);
      // The pinned shape goes along with its key.
      const slid = pin === undefined ? null : slidPin(core.instrument(), pin, pc(tonic) - pc(had.tonic), strumOwnKey);
      strumShapes = { ...unpinned(strumShapes), ...(slid === null ? {} : { pin: slid }) };
      const off = pin !== undefined && slid === null ? `The pinned ${pin.chord} cannot move to this key, so it is no longer pinned` : keepPin(slid ?? undefined);
      keepStrum();
      // Another note moves every chord by as much, which is what was asked for; another mode makes other chords of them.
      if (strumProgressionId === OWN && mode !== had.mode && ownTitle(was.own.slots) !== ownTitle(own.slots)) core.showToast(`Your chords are now those of ${strumChords().keyLabel}${off === null ? "" : `. ${off}`}`, () => putBack(was, "fresh"));
      else if (off !== null) core.showToast(off, () => putBack(was, "fresh"));
      // A preset in another key is another drill; one that the player named is still that one.
      if (from?.named === true && linked()?.id !== from.id) {
        remember();
        comesFrom(from.id);
      }
      // The same bars in another key: it starts again, from the bar that was chosen.
      restrum("fresh");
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
    setBeats: (beatsPerBar) => setClicks({ beatsPerBar }),
    setClickSound(next) {
      clickSound.set(next);
      if (sounding.at !== "silent") return;
      wake();
      const { clock, sink } = audio();
      const one = { voice: "click", duration: 0.05 } as const;
      sink.schedule(
        [
          { ...one, time: 0, velocity: 1, level: "accent" },
          { ...one, time: 0.4, velocity: 0.75, level: "normal" },
        ],
        clock.now() + START_LEAD_SECONDS,
        { metronome: true },
      );
    },
    setDrumBeat(beat) {
      if (beat !== null && !drumBeats(config().beatsPerBar).some((g) => g.id === beat)) return;
      // Without drums the click is all there is, and it is there with the next beat too.
      clickDrums = beat === null ? NO_DRUMS : { ...clickDrums, beat };
      setMetronome(swingWithDrums({}));
    },
    setDrumClick(click) {
      const first = click || drumBeat() !== undefined ? undefined : drumBeats(config().beatsPerBar)[0];
      clickDrums = { beat: first?.id ?? clickDrums.beat, click };
      setMetronome(first === undefined ? {} : swingWithDrums({}));
    },
    setSubdivision: (subdivision: Subdivision) => setClicks({ subdivision }),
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
    playTriad(place) {
      if (deckNow()?.kind !== "scale" || drill.triadShapes().length === 0) return;
      const { from, shapes } = drill.triadsPlayed();
      // One that is not of the change that is looped brings all of them back.
      if (place < from || place >= from + shapes.length) drill.commands.pairTriads(null);
      const d = deckNow();
      const bar = d?.piece.timeline.bars[place - drill.triadsPlayed().from];
      if (d !== undefined && bar !== undefined) goOnFrom(d, bar.startTick);
    },
    playKey(place) {
      if (kind !== "keys") return;
      if (deckNow() === undefined && !commands.start("keys").ok) return;
      const d = deckNow();
      const step = d?.piece.track[place];
      // The first key is where it starts by itself, after its count-in.
      if (d !== undefined && step !== undefined && !(place === 0 && d.last < 0)) goOnFrom(d, step.startTick);
    },
    start(want) {
      // One that sounded already is over, and the one that starts now is counted on its own, from the place that was asked for.
      const from = strumFrom;
      end();
      strumFrom = from;
      drill.silence();
      deps.silencePlayer();
      wake();
      kind = want;
      if (kind === "strumming") {
        const made = planStrum(undefined, "fresh");
        if (!made.ok) return refused(made.reason, made.message);
        enter({ at: "strumming", run: newRun(), play: made.play }, made.sound);
        const song = songNow();
        if (song !== null) core.played(song.id);
        done();
        refreshBeat();
        return OK;
      }
      if (kind === "scale" || kind === "keys") {
        const made = makeDeck();
        if (!made.ok) return refused(made.reason, made.message);
        if (kind === "scale") drill.showTriads();
        enter({ at: "exercise", run: newRun(), deck: made.deck }, () => soundDeck(made.deck));
        done();
        refreshBeat();
        return OK;
      }
      enter({ at: "click", run: newRun() }, () => metronome.start(config(), metronomeDrums()));
      view.refresh();
      refreshBeat();
      return OK;
    },
    stop() {
      end();
    },
    changeDrill: (next) =>
      goTo(() => {
        kind = next;
      }),
    openTopic(topic) {
      if (topicNow() === topic) return;
      switch (topic) {
        case "songs": {
          const id = [lastSong, ...songsPracticed()].find((x) => x !== null && Boolean(deps.song(x)));
          if (id !== undefined && id !== null) openSong(id);
          return;
        }
        case "progressions":
          if (unopened.has(topic)) {
            openFirst(topic);
            return;
          }
          goTo(() => {
            kind = "strumming";
            strumSong = null;
            strumFrom = 0;
          });
          return;
        case "keys":
        case "metronome":
          goTo(() => {
            kind = topic === "keys" ? "keys" : "click";
          });
          return;
        default: {
          if (topic === "scales" && unopened.has(topic)) {
            openFirst(topic);
            return;
          }
          const type = LENS_OF[topic];
          const before = drill.current().choice.type === type || lensLeft[type] !== undefined ? undefined : lastOn(topic);
          goTo(() => {
            kind = "scale";
            // Not opened since the app was started: it is as it was at the last visit.
            if (before !== undefined) applyData(before);
            else if (drill.current().choice.type !== type) drill.commands.setLens(lensLeft[type] ?? FIRST_LENS[type]);
          });
        }
      }
    },
    pickRecent(id) {
      const rec = remembered.find((r) => r.id === id && r.started);
      if (rec === undefined) return refused("no-such-drill", "That drill is not in the list any more.");
      remember();
      end();
      show(rec);
      unopened.delete(topicNow());
      remember({ touch: true });
      // It may be on another page.
      core.deps.navigate("practice");
      return done();
    },
    setKeys(patch) {
      const start = patch.start ?? keysChoice.start;
      let thing = patch.thing ?? keysChoice.thing;
      const order = patch.order ?? keysChoice.order;
      if (drillThingOf(thing) === undefined || !ORDERS.includes(order)) return refused("bad-drill", "That is not something the keys can be drilled in.");
      thing = playableThing(thing, start);
      keysChoice = { thing, order, start };
      lastThings = { ...lastThings, [thing.kind]: thing };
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
      if (clickNow() === on) return;
      if (drumsClick()) {
        band = { ...band, click: on };
        keepStrum();
      } else clickOn = on;
      const d = deckNow();
      if (d !== undefined) {
        // The same round, from where it is, with the click on or off.
        const { tick } = d.runtime.getSnapshot().position;
        remakeDeck({ tick, bars: barsOf(d) });
      }
      restrum("now");
      view.refresh();
    },
    openEntry(id) {
      const found = entries.find((e) => e.id === id);
      const song = found === undefined ? null : songOf(found);
      if (song !== null && deps.titles().has(song)) {
        deps.openItem(song);
        return done();
      }
      const rec = found === undefined ? undefined : drillOf(found);
      return rec === undefined ? refused("no-such-drill", "That is not there to open any more.") : commands.pickRecent(rec.id);
    },
    deleteEntry(id) {
      const found = entries.find((e) => e.id === id);
      if (found === undefined) return refused("no-such-entry", "That entry is not in the history any more.");
      // What is sounding goes on being counted, from now, into a new entry.
      if (sounding.at !== "silent" && sounding.run.entry === id) sounding.run = { ...newRun(), from: tempoInForce() };
      const at = entries.indexOf(found);
      keepEntries(entries.filter((e) => e !== found));
      core.updateProfile((p) => ({ ...p, practice: withoutMinutes(p.practice, found.date, found.minutes, found.focus) }));
      core.showToast(`Deleted ${found.title}`, () => {
        keepEntries([...entries.slice(0, at), found, ...entries.slice(at)]);
        core.updateProfile((p) => ({ ...p, practice: addSession(p.practice, found.date, found.minutes, found.focus) }));
        return Promise.resolve(done());
      });
      return done();
    },
    setExercise(patch) {
      exercise = { ...exercise, ...patch };
      restartExercise();
      done();
    },
    save(name) {
      const now = keepable();
      if (now === null) return refused("nothing-to-save", kind === "strumming" ? "This song is in your songs already." : "There is nothing to save here.");
      if (now === "view") {
        const r = drill.saveView();
        return r.ok ? done() : refused(r.reason, r.message);
      }
      if ("ok" in now) return refused(now.reason, now.message);
      const own = name === undefined ? undefined : clipText(name, NAME_MAX_CHARS).trim();
      if (own === "") return refused("no-name", "Give it a name.");
      const from = linked();
      if (own === undefined && from !== null) {
        if (deps.isAs(from, now)) return done();
        const title = from.named === true ? from.title : freeTitle(now.title, now.recipe.bpm, from.id);
        deps.update({ ...from, ...now, title });
        core.showToast(title === from.title ? `Updated ${title}` : `Updated ${from.title}. It is now ${title}`, () => {
          deps.update(from);
          return Promise.resolve(done());
        });
        return done();
      }
      const id = core.deps.newId();
      const there = deps.add({ ...now, id, title: own ?? freeTitle(now.title, now.recipe.bpm), addedOn: core.today(), ...(own === undefined ? {} : { named: true }) }, own !== undefined);
      remember({ saved: there === null ? id : (deps.savedAs(now) ?? null) });
      return done();
    },
    setPattern(id) {
      const next = patternById(id);
      if (next === undefined) return refused("no-such-pattern", "That strumming pattern does not exist.");
      if (onChord()) {
        chordPattern = next;
        keepStrum();
        restartExercise();
      } else {
        const was = beatFor(band, preset)?.id;
        preset = next;
        if (next.meter[0] === 4) picked = next;
        keepStrum();
        restrum();
        const beat = beatFor(band, preset);
        if (strumSong === null && bandPlays(band) && beat !== undefined && beat.id !== was) core.showToast(`The beat is now ${beat.name}, which fits ${next.name}`);
      }
      return done();
    },
    setBeat(id) {
      if (!beatsFor(preset).some((g) => g.id === id)) return refused("no-such-beat", "That beat does not go with this pattern.");
      // A beat that is chosen is one to be heard.
      changeBand({ ...band, beat: id, ...(bandPlays(band) ? {} : { drums: { ...band.drums, on: true }, click: false }) });
      return OK;
    },
    setBandPart(part, patch) {
      const next = { ...band[part], ...patch };
      changeBand({ ...band, [part]: { ...next, level: Math.min(100, Math.max(0, next.level)) }, ...(part === "drums" && next.on && !band.drums.on ? { click: false } : {}) });
    },
    setStrumProgression(id) {
      if (id !== OWN && !PROGRESSION_PRESETS.some((p) => p.id === id)) return refused("no-such-progression", "That progression does not exist.");
      keepTaps();
      const { pin } = strumChords().how;
      strumSong = null;
      strumProgressionId = id;
      if (id === OWN) strumOwnKey = own.key;
      // A preset that is chosen is the preset, whatever was saved of it.
      else comesFrom(null);
      strumFrom = 0;
      const off = keepPin(pin);
      if (off !== null) core.showToast(off);
      keepStrum();
      restrum("fresh");
      return done();
    },
    openSavedProgression: (id) => deps.openItem(id),
    openOwnProgression() {
      if (topicNow() === "progressions" && strumProgressionId === OWN) return;
      unopened.delete("progressions");
      goTo(() => {
        kind = "strumming";
        strumSong = null;
        strumFrom = 0;
        strumProgressionId = OWN;
        strumOwnKey = own.key;
      });
    },
    addProgressionChord(name, at) {
      const chord = chordOf(name);
      if (chord === undefined) return refuse("unknown-chord", `"${name.slice(0, 20)}" is not a chord the app knows. Write it like Am7.`);
      if (totalBars(strumChords().slots) >= MAX_TOTAL) return tooLong();
      changeOwn((slots) => [...slots.slice(0, at), { chord, bars: 1, voicing: null }, ...(at === undefined ? [] : slots.slice(at))]);
      return OK;
    },
    removeProgressionChord: (box) => changeOwn((slots) => slots.filter((_, i) => i !== box)),
    moveProgressionChord(box, to) {
      const { length } = strumChords().slots;
      if (box !== to && box >= 0 && box < length && to >= 0 && to < length) changeOwn((slots) => moved(slots, box, to));
    },
    setProgressionBars(box, bars) {
      const { slots } = strumChords();
      const slot = slots[box];
      if (slot === undefined || !Number.isInteger(bars) || bars < 1 || bars > Math.max(MAX_BARS, slot.bars)) return refuse("no-such-bars", `A chord lasts 1 to ${String(MAX_BARS)} bars.`);
      if (totalBars(slots) - slot.bars + bars > MAX_TOTAL) return tooLong();
      changeOwn((all) => all.map((s, i) => (i === box ? { ...s, bars } : s)));
      return OK;
    },
    nextProgressionShape(box) {
      const c = strumChords();
      const v = c.picks[totalBars(c.slots.slice(0, box))];
      if (c.slots[box] !== undefined && v !== undefined && v.options.length > 1) changeOwn((slots) => slots.map((s, i) => (i === box ? { ...s, voicing: (v.pick + 1) % v.options.length } : s)));
    },
    clearProgression() {
      if (strumChords().slots.length > 0) changeOwn(() => [], "Cleared the chords");
    },
    goToChord(chord) {
      if (tapping !== null) return commands.startTapping(chord);
      if (sounding.at === "strumming") return commands.startProgressionAt(chord);
      if (strumChords().chords[chord] === undefined) return refused("no-such-chord", "The progression has no such bar.");
      strumFrom = chord;
      return done();
    },
    startProgressionAt(chord) {
      if (strumChords().chords[chord] === undefined) return refused("no-such-chord", "The progression has no such bar.");
      strumFrom = chord;
      return commands.start("strumming");
    },
    startTapping(from = strumFrom) {
      const song = songNow();
      if (song === null || strumChords().chords[from] === undefined) return refused("no-song", "Open a song first.");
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
      if (sounding.at === "strumming") strumFrom = strumPlace().chord ?? strumFrom;
      deps.setTiming(song.id, next);
      core.setTempo(tempo * times);
      restrum("fresh");
      return done();
    },
    pinProgressionShape(box) {
      const c = strumChords();
      const slot = c.slots[box];
      const v = c.picks[totalBars(c.slots.slice(0, box))];
      const shape = v?.options[v.pick];
      if (slot === undefined || shape === undefined) return refuse("no-such-shape", "This chord has no shape to pin.");
      strumShapes = { ...unpinned(shapesNow()), pin: { chord: chordText(slot.chord), frets: [...shape.frets] } };
      forgetChosen();
      keepStrum();
      restrum();
      return done();
    },
    unpinProgressionShape() {
      if (strumChords().how.pin === undefined) return;
      strumShapes = unpinned(strumShapes);
      forgetChosen();
      keepStrum();
      restrum();
      done();
    },
    progressionsWithChord() {
      const shape = drill.chordShape();
      const inst = core.instrument();
      return shape === null ? [] : memo("progressions with the chord", [shape, inst], () => progressionsWith(inst, shape.chord, shape.voicing.frets));
    },
    playChordIn({ presetId, key, pin }) {
      if (!PROGRESSION_PRESETS.some((p) => p.id === presetId)) return refuse("no-such-progression", "That progression does not exist.");
      unopened.delete("progressions");
      goTo(() => {
        kind = "strumming";
        strumSong = null;
        strumProgressionId = presetId;
        strumOwnKey = key;
        // Not in the meter of a song that was played before.
        if (preset.meter[0] !== 4) preset = picked;
      });
      // After what the page remembers of this progression.
      comesFrom(null);
      strumFrom = 0;
      strumShapes = { ...FIRST_SHAPES, pin };
      keepStrum();
      remember({ touch: true });
      refreshBeat();
      return done();
    },
    setProgressionShapes(patch) {
      // Another choice of shapes lets go of the pinned one.
      const next = { ...unpinned(shapesNow()), ...patch };
      if (readShapes(next) === undefined || !stringSets(core.instrument()).some((s) => sameStrings(s.value, next.strings))) return refused("no-such-shapes", "These strings cannot be used.");
      strumShapes = next;
      forgetChosen();
      keepStrum();
      restrum();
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
      if (kind === "click") return refused("nothing-to-open", "A click has no notes to see as a song.");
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
      const song = songNow();
      if (song !== null) return songInPlayer();
      const { recipe } = strumProgression();
      const made = recipe === null || !isBand(band) ? strumProgression().made : progressionPiece(withBand(recipe), strumChords().title);
      if (!made.ok) return refused(made.reason, made.message);
      end();
      deps.play({ itemId: null, kind: "progression", title: strumChords().title, artist: null, piece: made.value, song: null });
      return done();
    },
    logSession(minutes, focus, date = core.today()) {
      const what = typedFocus(focus);
      if (!(minutes > 0) || minutes > DAY_MINUTES) return refused("no-minutes", "Say how many minutes you practiced.", "minutes");
      if (what === "") return refused("no-focus", "Say what you practiced.", "focus");
      if (what === null) return refused("no-focus", "That word cannot be used here. Say it another way.", "focus");
      if (!isIsoDate(date) || date > core.today()) return refused("no-day", "Choose today or a day before it.");
      core.updateProfile((p) => ({ ...p, practice: addSession(p.practice, date, minutes, what) }));
      keepEntries([...entries, { id: core.deps.newId(), drill: null, date, title: what, focus: what, minutes, from: null, to: null, byHand: true }]);
      core.showToast(`${String(Math.round(minutes))} ${Math.round(minutes) === 1 ? "minute" : "minutes"} logged${date === core.today() ? "" : ` on ${date}`}`);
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
    printLesson() {
      const sheet = sheetNow();
      if ("ok" in sheet) return refused(sheet.reason, sheet.message);
      // One that the player named goes by that name, with what it is after it.
      const from = linked();
      const named = from?.named === true ? { title: from.title, facts: [sheet.title, ...sheet.facts] } : {};
      core.deps.openFile(fileNameOf(from?.named === true ? from.title : sheet.title, ".pdf"), "application/pdf", lessonPdf({ ...sheet, ...named, date: core.today() }));
      return OK;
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
      const lens = drill.lens() ?? plainLens(own);
      const r = readLink(core, code, appState(lens));
      if (!r.ok) return refused(r.reason, r.message);
      const { state } = r;
      if (kind !== "scale") end();
      kind = "scale";
      showDrillLens(state.lens);
      unopened.delete(topicNow());
      exercise = state.exercise ?? exercise;
      const pattern = PRESETS.find((p) => p.text === state.strumPattern);
      if (onChord()) {
        chordPattern = pattern ?? chordPattern;
        keepStrum();
      } else preset = pattern ?? preset;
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
  function takeKept(): string | null {
    const left = readDrills(readJson(keptDrills.read()));
    // One chord strummed over and over had a page of its own once: it is the Chords page now, and what that drill kept is let go.
    remembered = left.drills.filter((r) => r.kind !== "strumming" || (isObject(r.data) && r.data.what !== "chord"));
    uses = Math.max(0, ...remembered.map((r) => r.at));
    return left.current;
  }
  const current = takeKept();
  // The neck comes back as it was left, which may be another view than that of the last scale drilled.
  const neck = remembered.filter((r) => r.kind === "scale").sort((a, b) => b.at - a.at)[0];
  if (neck !== undefined) applyData(neck, !drill.restored);
  // The one that was used last comes last.
  const others = (["progressions", "songs", "keys", "metronome"] as const).flatMap((topic) => lastOn(topic) ?? []);
  for (const rec of others.sort((a, b) => a.at - b.at)) applyData(rec);
  const onThePage = remembered.find((r) => r.id === current);
  if (onThePage === undefined) core.setTempo(FIRST_TEMPO);
  else show(onThePage, !drill.restored);
  const openOn = topicNow();
  if (openOn === "scales" || openOn === "progressions") openFirst(openOn);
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
      if (tempoMoved) metronome.update(config(), metronomeDrums());
      last = now;
      if (tempoMoved || instrumentMoved) restrum("now");
      // The exercise is made again for another instrument; for another tempo only its speed moves.
      if (instrumentMoved) restartExercise();
      const d = deckNow();
      if (tempoMoved && d !== undefined) tuneDeck(d);
    }
    view.refresh();
  });
  // Another key, scale or shape: the drill is another one at once, and one that sounds goes on in it from its first bar.
  drill.onStale(() => {
    const { choice } = drill.current();
    lensLeft[choice.type] = choice;
    restartExercise();
    view.refresh();
  });
  drill.onOpened(() => {
    if (kind !== "scale") {
      end();
      kind = "scale";
    }
    unopened.delete(topicNow());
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
    openSong,
    openSongAt,
    openProgression,
    openExercise,
    logSong,
    logJam,
    logLick,
    logTechnique,
    songGone(id) {
      if (lastSong === id) lastSong = null;
      if (strumSong !== id) return;
      tapping = null;
      if (sounding.at === "strumming") end();
      strumSong = null;
      strumFrom = 0;
      if (kind === "strumming") arrive();
      else view.refresh();
    },
    reread() {
      entries = readEntries(readJson(keptLog.read()));
      takeKept();
      written = "";
      view.refresh();
    },
    rereadLog() {
      entries = readEntries(readJson(keptLog.read()));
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
