/**
 * The contract of the session layer: what each screen reads and what it may
 * ask for (04 section 5). A screen never touches the engine; it reads the
 * state of its facade and calls its commands.
 *
 * - State is plain values and view-models. It changes on user actions and at
 *   most a few times a second while playing, so a screen may read all of it.
 * - What changes with every frame or click is kept apart in a "live" view
 *   ({@link PlayFrame}, {@link PracticeBeat}), read through its own hook by the
 *   one component that draws it.
 * - Commands never throw. One that can be refused returns an {@link Outcome}
 *   whose message is ready to show.
 * - Bars are 1-based everywhere, as shown to the player. Ticks are the exact
 *   positions the ribbon and the transport view-model carry.
 */

import type {
  TriadInversion,
  Point,
  AccentRule,
  BendDepiction,
  BendGaugeVM,
  CameraPolicy,
  CagedShape,
  ChordDiagramVM,
  ChordQualityId,
  ClickLevel,
  ClockMode,
  ColorBy,
  CountInBars,
  DegreeLabel,
  ExerciseDirection,
  ExercisePattern,
  ExerciseRhythm,
  ExerciseVM,
  FretEventId,
  FretNumber,
  Handedness,
  ImportVM,
  IsoDate,
  KeyMode,
  LabelMode,
  LensDetailVM,
  LensPickerVM,
  Lookahead,
  MarkerVM,
  MetronomeVM,
  ShortcutKeys,
  ThemeChoice,
  NeckVM,
  NoteName,
  NowNextVM,
  NowPlayingVM,
  PickingStyle,
  PositionVM,
  PracticeLogVM,
  ScaleId,
  SilentBars,
  SpeedTrainer,
  StringNumber,
  StringSet,
  StringVM,
  StrumGridVM,
  StrumSlotVM,
  Subdivision,
  TabRibbonVM,
  Tick,
  TransportVM,
  TuningId,
} from "@gt/contracts";
import type { LabelGroup } from "./defaults";
import type { BandPart } from "./band";
import type { ClickSound } from "./clickSound";
import type { FolderNames } from "./folderNames";
import type { ProgressionFit } from "./fits";
import type { ChordShapes, NeckArea } from "./shapes";
import type { TrackRow } from "./trackChoice";

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

/**
 * What a command that can be refused returns. `message` is plain words for the
 * player. `field` names the input that was refused, when it is one the player
 * typed in, so that the message can stand under it.
 */
export type Outcome = { ok: true } | { ok: false; reason: string; message: string; field?: string };

/** The four destinations. */
export type Screen = "play" | "practice" | "library";

/** Where a visit can end: a screen, or the cards all practice starts from, which are a page of Practice with no drill on it. */
export type Place = Screen | "cards";

/** One option of a picker. */
export interface Option<T extends string | number = string> {
  value: T;
  label: string;
}

/** A store a screen can read and subscribe to, and the commands that change it. */
export interface Facade<State, Commands> {
  /** The current state; the same object until something in it changes. */
  getState(): State;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The commands; the same object for the life of the session. */
  readonly commands: Commands;
}

/** A value that changes with every frame or click. */
export interface Live<T> {
  /** The current value; the same object until it changes. */
  get(): T;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** A stretch of ticks: what 0 to 1 across a `TabRibbonVM` stands for. */
export interface TickSpan {
  readonly startTick: Tick;
  readonly endTick: Tick;
}

/** What a library item is. */
export type ItemKind = "song" | "progression" | "exercise" | "lens";

// ---------------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------------

/** How the finger numbers on the neck came about. */
export type Fingering =
  /** No fingers are known. */
  | "none"
  /** Written in the file. */
  | "written"
  /** Worked out by the app: show "fingering: suggested". */
  | "suggested";

/** Where the notes of the chosen track are. */
export interface SongBars {
  /** One per bar, in the order the header counts: a note starts in it or is still sounding into it. */
  notes: readonly boolean[];
  /** The bar, from 1, of the first note: where the piece starts. 1 for a track with no notes. */
  start: number;
  /** One per bar: the name the file gives the part of the song the bar is in, `null` before the first name. */
  inSection: readonly (string | null)[];
  /** The names the file gives the parts of the song, each at its first bar, in order; none for anything but a song. */
  sections: readonly SongSection[];
}

/** A name the file gives a part of the song, and the bar, from 1, it starts at. */
export interface SongSection {
  name: string;
  bar: number;
}

/** A place in a song to open it at: a bar from 1, the track when given, and a loop (bars from 1, both included) when given. */
export interface SongPlace {
  bar: number;
  trackId?: string;
  loop?: { from: number; to: number };
}

/** A named place in a song (kept with the song). */
export interface Bookmark extends SongPlace {
  id: string;
  name: string;
  trackId: string;
}

/** A bookmark as a row of the Library shows it. */
export interface RowBookmark extends Bookmark {
  /** The name of its track when the song has more than one to play, else `null`. */
  track: string | null;
}

/** The Play screen, apart from what moves with every frame. */
export interface PlayState {
  /** `empty`: nothing chosen yet; `loading`; `ready`; `failed`: `message` says why. */
  status: "empty" | "loading" | "ready" | "failed";
  /** Why a piece could not be opened or an action was refused, in plain words; `null` when all is well. */
  message: string | null;
  /** Library id of the piece, `null` for one that has not been saved. */
  itemId: string | null;
  /** What was opened, `null` when nothing is. */
  kind: ItemKind | null;
  /** Library id of the song with words whose chords these are: it has a page with the words too. `null` for anything else. */
  sheet: string | null;
  /** Header and form grid: title, artist, section, bar n of N, whole seconds. */
  nowPlaying: NowPlayingVM | null;
  /** The chosen track bar by bar, worked out once per loaded piece (the same object from one state to the next); `null` when nothing is open. */
  songMap: SongBars | null;
  /** The bookmarks of the open song, in the order they were saved; `null` for anything but a song of the Library. */
  bookmarks: readonly Bookmark[] | null;
  /** The chord sounding now, `null` without a chord track. */
  chordName: string | null;
  /** The key the pattern on the neck is worked out from. */
  keyLabel: string | null;
  /** The pattern on the neck in words, and whether the player pinned it. */
  lens: { title: string; pinned: boolean } | null;
  /** Play, pause, speed, tempo, count-in, loop, clock mode, bar, and which controls are enabled. */
  transport: TransportVM | null;
  /** The chord now and the next one, with diagrams; its count of bars is as of the last beat. `null` without chords. */
  nowNext: NowNextVM | null;
  /** The tracks of the file to choose from (percussion left out, a track without notes last) and which one is playing; empty for anything but a song. */
  tracks: readonly TrackRow[];
  /** Other tracks of the song play along: there is a balance to set (balance.ts). */
  band: boolean;
  /** The file has no timing: the piece goes by at a steady pace and its notes are not heard, but for a step. */
  silent: boolean;
  /** The import report of a song, `null` for generated pieces. */
  report: ImportVM | null;
  /** Issues worth the player's attention in the report (warnings and errors); 0 hides the badge. */
  warningCount: number;
  /** True while the track picker is open. */
  trackPickerOpen: boolean;
  /** True in Stage mode. */
  stage: boolean;
  /** Where the finger numbers come from. */
  fingering: Fingering;
  /** The neck settings as chosen. */
  neck: { camera: CameraPolicy; colorBy: ColorBy; lookahead: Lookahead; depiction: BendDepiction };
  /** What color means right now: `role` although `finger` was chosen when the fingers are too uncertain to show as fact. */
  colorByInForce: ColorBy;
}

/** What the neck and the ribbon draw this frame. Each part is built when it is first read. */
export interface PlayFrame {
  /** The neck in view; the same object while the camera holds. */
  readonly neck: NeckVM;
  /** Every marker: pattern, visiting notes, sounding notes, what comes next. */
  readonly markers: readonly MarkerVM[];
  /** The strings, bent where a bend bends them. */
  readonly strings: readonly StringVM[];
  /** One gauge per bend in progress; empty when nothing bends. */
  readonly bends: readonly BendGaugeVM[];
  /** The notes with vibrato, for the static badge of reduced motion. */
  readonly vibrato: readonly FretEventId[];
  /** The numbers in the markers are fingers. */
  readonly fingers: boolean;
  /** The pattern on the neck in words (the neck's name). */
  readonly title: string;
  /**
   * The tab from the bar before the current one to two bars after it, for every
   * form of `TabRibbon`; `bars` and `glyphs` keep their identity inside a bar.
   * Its `loop` ends at the window: the exact one is `PlayState.transport.loop`.
   */
  readonly ribbon: TabRibbonVM;
  /** The ticks `ribbon` was built for, on bar lines; the same object while the window holds. */
  readonly span: TickSpan;
  /** Changes with every seek, every return of a loop and every new piece, never with a mere camera move (NeckView's `cut`). */
  readonly cut: number;
  /** The bar the picture is in, from 0. */
  readonly bar: number;
  /** Tick the picture shows (0 during a count-in). */
  readonly tick: Tick;
  /** Where the picture is in words: "bar 3, beat 2", or "count-in". */
  readonly place: string;
  /** Wall-clock milliseconds while playing, absent while paused (NeckView's `nowMs`). */
  readonly nowMs: number | undefined;
}

export interface PlayCommands {
  /**
   * Opens a library item by id and shows it in the player, paused where the piece starts: the bar of its first note,
   * or bar 1 when it has no notes. Bar 1 can always be sought.
   */
  openItem(id: string): Promise<Outcome>;
  /**
   * Opens a song at a place and shows it in the player. The song that is open already is not opened again (another
   * track is chosen first) and goes on playing if it was; from anywhere else it ends paused. The place's loop is set,
   * or the loop is cleared when it has none. A track that is gone gives the song's own, a bar past the end the last
   * bar, and a loop that does not fit is left out.
   */
  openAt(id: string, place: SongPlace): Promise<Outcome>;
  /** Keeps a place of the open song under a name, on the track that plays. */
  addBookmark(name: string, place: Omit<SongPlace, "trackId">): Outcome;
  /** Gives a bookmark of the open song another name. */
  renameBookmark(id: string, name: string): Outcome;
  /**
   * Goes to a bookmark of the open song, on the track that plays. A loop kept with it is set; without one the loop that is set stays. From the
   * Library a bookmark is opened with `openAt`, on its own track.
   */
  goToBookmark(id: string): Outcome;
  /** Moves a bookmark of the open song to another bar, and a loop kept with it as far; the note that says so offers to undo it. */
  moveBookmark(id: string, bar: number): Outcome;
  /** Removes a bookmark of the open song; the note that says so offers to undo it. */
  removeBookmark(id: string): Outcome;
  /** Shows the track picker. */
  openTrackPicker(): void;
  /** Hides the track picker. */
  closeTrackPicker(): void;
  /**
   * Switches to another track of the same file, at the same place in the song. Where that place is before the bar of
   * the new track's first note and no loop is set, it goes to that bar.
   */
  chooseTrack(trackId: string): Promise<Outcome>;
  /** Enters or leaves Stage mode; the screen is kept awake while in it. */
  toggleStage(): void;
  /**
   * How many frets the neck should show, from the screen's width (CX-09): the camera's 10-fret window is widened to it
   * round its own, so every note the camera keeps in view stays in view; 0 or no more than the camera has leaves it as it is.
   */
  setFrets(frets: number): void;
  /** Jumps to a tick of the ribbon. */
  seekToTick(tick: Tick): void;
  /** Jumps to the start of a bar (1-based). */
  seekBar(bar: number): void;
  /** Goes back to the start of the loop, or of the piece: the bar of its first note. */
  backToStart(): void;
  /** Loops from tick `a` up to tick `b`; the ends move outward to the nearest note or bar line. */
  setLoop(a: Tick, b: Tick): void;
  /**
   * Loops from the start of bar `fromBar` to the end of bar `toBar`, both counted from 1 as the header counts and both included. Out-of-range
   * ends are brought into the piece, and an end before the start becomes the start's own bar.
   */
  setLoopBars(fromBar: number, toBar: number): void;
  /** Loops the bar being played, or clears the loop when it is that bar already. */
  loopCurrentBar(): void;
  /** Removes the loop. */
  clearLoop(): void;
  /** Keeps the pattern shown now for the whole piece. */
  pinLens(): Outcome;
  /** Lets the pattern follow the music again. */
  unpinLens(): void;
  /** Whether the neck follows the hand or shows every fret. 04 also names `fixed`, which the engine does not have. */
  setCameraPolicy(policy: CameraPolicy): void;
  /** What color means: the finger or the note's role. */
  setColorBy(colorBy: ColorBy): void;
  /** How far ahead the next notes are ringed. */
  setLookahead(lookahead: Lookahead): void;
  /** Whether a bend moves the marker across the strings or along one. */
  setBendDepiction(depiction: BendDepiction): void;
  /** Starts playing. */
  play(): void;
  /** Pauses. */
  pause(): void;
  /** Playback speed, 0.25 to 1. */
  setSpeed(speed: number): void;
  /** Bars of clicks before the music. */
  setCountIn(bars: CountInBars): void;
  /** Time (`metric`) or Step (`step`). Time is refused for a file whose timing cannot be trusted. */
  setClockMode(mode: ClockMode): Outcome;
  /** Shows the song with its words, at the bar and the tempo it has here. Refused for a piece that has none. */
  showWords(): Outcome;
  /** Step mode: the next note or chord. */
  stepForward(): void;
  /** Step mode: the one before. */
  stepBack(): void;
}

// ---------------------------------------------------------------------------
// The neck of Practice: the view on it
// ---------------------------------------------------------------------------

/**
 * A key a screen owns (UX-03a): the note and the mode, in words, and the choices for each. Every owner of a key
 * (the view on the neck, the strumming) has one of its own; none is shared.
 */
export interface KeyChoice {
  tonic: NoteName;
  mode: KeyMode;
  /** "A minor". */
  label: string;
  /** Key notes in circle-of-fifths order. */
  tonics: readonly { note: NoteName; label: string }[];
  modes: readonly Option<KeyMode>[];
}

/** The five kinds of lens. */
export type LensType = "scale" | "chord" | "arpeggio" | "triads" | "intervals";

/** Which position system the neck is cut into; `whole` is the whole neck. */
export type PositionChoice = "caged" | "3nps" | "box" | "diagonal" | "blues" | "whole";

/** A lens as the pickers choose it. The key is the neck's own (`ExploreState.key`); `root` left out means the key's own note. */
export type LensChoice =
  | { type: "scale"; scale: ScaleId }
  | { type: "chord"; root?: NoteName; quality: ChordQualityId }
  | { type: "arpeggio"; root?: NoteName; quality: ChordQualityId }
  | { type: "triads"; root?: NoteName; quality: ChordQualityId }
  | { type: "intervals"; degrees: readonly DegreeLabel[] };

/** The chord designer: tap notes on the neck and read what they make. */
export interface DesignerState {
  /** True while a tap on the neck adds or removes a note instead of only sounding it. */
  active: boolean;
  /** The notes put down, one per string at most. */
  notes: readonly { string: StringNumber; fret: FretNumber }[];
  /** The chord they make, `null` with too few notes or when they make none. */
  name: string | null;
  /** Other names for the same notes. */
  alternatives: readonly string[];
  /** The notes as a chord diagram, once they have a name. */
  diagram: ChordDiagramVM | null;
}

/** How the chord lens is shown: on the neck, or as a chart of upright boxes. */
export type ChordView = "neck" | "chart";

/** One way to play a chord of the chart. */
export interface ChartShape {
  diagram: ChordDiagramVM;
  /** Its place in `ExploreState.voicings` once the chord is chosen: what the neck view steps through, and what `showVoicing` takes. */
  place: number;
}

/** One chord type of the chart: its name and its shapes, from the open position up the neck. */
export interface ChartChord {
  quality: ChordQualityId;
  /** As written on a chart: "Am7". */
  symbol: string;
  /** In words, for a name: "A minor 7". */
  words: string;
  shapes: readonly ChartShape[];
  /** The shape (index in `shapes`) that is on the neck, `null` when this is not the chord that is chosen. */
  current: number | null;
}

export interface ExploreState {
  /** Why the last action was refused, in plain words; `null` when all is well. */
  message: string | null;
  /** The neck's own key: nothing set on another screen changes it. */
  key: KeyChoice;
  /** Which kind of lens is on the neck. */
  type: LensType;
  /** The lens as chosen, to mark the current option of a picker. */
  choice: LensChoice;
  /** Scale list, position list and labels of the lens. */
  picker: LensPickerVM;
  /** Roots for the chord pickers: twelve notes round the circle of fifths from the key note. The key note and the other notes of the key are spelled as the key spells them, the rest the usual way (Bb, Eb, Ab, Db, F#). */
  roots: readonly { note: NoteName; label: string }[];
  /** Chord qualities the current type can show. */
  qualities: readonly Option<ChordQualityId>[];
  /** The lens in words. */
  title: string;
  /** The title at every position of the system in use, in order: the toolbar keeps room for the longest. */
  titles: readonly string[];
  /** The neck in view. */
  neck: NeckVM;
  /** The markers to draw. */
  markers: readonly MarkerVM[];
  /** The strings (never bent here). */
  strings: readonly StringVM[];
  /** The position system: which ones suit this lens, the current position with its outline, and "n of N". */
  position: {
    system: PositionChoice;
    systems: readonly Option<PositionChoice>[];
    current: PositionVM | null;
    /** 1-based; 0 for the whole neck. */
    index: number;
    count: number;
    /** The name of every position, in order: the stepper keeps room for the longest. */
    labels: readonly string[];
  };
  /** Blues boxes: all of them, in order, for the map of the neck; empty for every other system. */
  boxMap: readonly MapBox[];
  /** Blues boxes: the markers, by `MarkerVM.key`, of the notes borrowed for color beside the box on view. */
  colorNotes: readonly string[];
  /** Formula, notes, mood and chords that fit. */
  detail: LensDetailVM;
  /** The degrees of `detail.degrees` the player has hidden; the formula stays whole. */
  hiddenDegrees: readonly DegreeLabel[];
  /** Name of the parent scale of a mode, `null` when there is none. */
  parentScale: string | null;
  /** Chord lens: every way to play it, easiest first, each with its "n of N"; empty for other lenses. */
  voicings: readonly ChordDiagramVM[];
  /** Index of the chosen voicing. */
  voicingIndex: number;
  /** The chord lens as the player asked to see it; always `neck` for the other lenses. */
  chordView: ChordView;
  /** The chart: every chord type of the root with its shapes, in a guitarist's order. Empty unless the chord lens is shown as a chart. */
  chart: readonly ChartChord[];
  /** The chord designer. */
  designer: DesignerState;
  /**
   * Triads lens: the string set, the sets to choose from, the compare switch (one string set) and the inversion shown
   * (all strings); `pair` is the first of two neighbors that are practiced alone. `null` for other lenses.
   */
  triads: { stringSet: TriadStrings; stringSets: readonly { value: TriadStrings; label: string }[]; compareInversions: boolean; inversion: TriadInversion; shapes: readonly TriadBox[]; picked: number | null; pair: number | null } | null;
  /** Chord lens with Labels on Fingers and the designer off: the barres of the chosen shape, one bar each; empty otherwise. */
  bars: readonly NeckLine[];
  /** Arpeggio lens: whether the shape's notes are numbered in the order they are picked, low to high; `null` for other lenses. */
  pickOrder: boolean | null;
  /** Scale lens cut into positions, with two or more: the switch that shows the next one; `null` elsewhere. */
  nextPosition: NextPosition | null;
  /** Chord lens: which note the shapes on offer have lowest; `null` for other lenses. */
  lowestNote: LowestNote | null;
  /** The line through the numbered notes in order; empty while pick order is off. */
  pickPath: readonly PickStep[];
  /** Labels are on Fingers and a marker carries one: the key says what the numbers stand for. */
  fingerKey: boolean;
  /** The intervals by name, and the one on the neck from each string. */
  intervals: IntervalsState;
  /** The cells that sound now, after `auditionLens`; empty when none does. */
  sounding: readonly { string: number; fret: number }[];
  /** Saved lenses, newest first. */
  savedLenses: readonly { id: string; name: string; title: string }[];
  /** The twelve roots in one row, C to B, the usual names, with the one the lens on view is on marked. */
  rootRow: readonly { note: NoteName; label: string; on: boolean }[];
  /** The types of the lens on view: everyday ones first, then the rest; `null` for intervals, which have no types. */
  types: TypeList | null;
  /** True while the lens sounds after `auditionLens`, until its last note has rung or it is stopped. */
  hearing: boolean;
}

/** An interval on the neck at a time: the root and one other note. A saved view or a link may hold several, which none of these is picked for. */
export interface IntervalsState {
  /** Up from the smallest, the octave last; the octave's degree is the root's own. */
  list: readonly { degree: DegreeLabel; number: string; name: string; on: boolean }[];
  /** The one on the neck; `null` when the lens is no interval, or holds several. */
  picked: { number: string; name: string } | null;
  /** The interval from a root on each string, lowest string first; empty with none picked. */
  shapes: readonly { diagram: ChordDiagramVM; label: string }[];
  /** The place in `shapes` of the one that is marked. */
  at: number;
  /** Where the note is from the root in that shape, and what the interval is good for; empty with none picked. */
  line: string;
}

/** One triad on the neck as a box: its diagram, and what tells it from the others (its inversion, or on all strings its string set). */
export interface TriadBox {
  diagram: ChordDiagramVM;
  label: string;
}

/** Triads: three neighboring strings, or every such set at once. */
export type TriadStrings = StringSet | "all";

/** One box of the map of the blues boxes. */
export interface MapBox {
  /** 1-based, as it is numbered on the neck. */
  number: number;
  /** "B.B. King box". */
  label: string;
  /** The one on view: its outline is `ExploreState.position.current`'s. */
  current: boolean;
  /** Its cells, in the unit box of `NeckVM`. */
  outline: readonly (readonly Point[])[];
}

/** The position after the one on the neck, an octave up where it must be to start higher. */
export interface NextPosition {
  on: boolean;
  /** What a position is called in the system on view. */
  word: "box" | "shape" | "position";
  /** It is on and the next one does not fit before the last fret, so nothing of it is drawn. */
  none: boolean;
  /** Its cells, in the unit box of `NeckVM`; empty while it is off. */
  outline: readonly (readonly Point[])[];
  /** The markers, by `MarkerVM.key`, of the notes in it and not in the position on the neck. */
  keys: readonly string[];
}

/** The note lowest in a chord's shapes: its root, another of the chord's first four tones by its number, or any of them. */
export interface LowestNote {
  /** "any", "1" for the root, else the tone's number ("3", "5", "7"). */
  value: string;
  options: readonly Option<string>[];
  /** Under "any": the shapes of `ExploreState.voicings` by their lowest note, in order; `null` otherwise. */
  groups: readonly { label: string; from: number; count: number }[] | null;
}

/** A straight piece of decoration on the neck, its ends in the unit box of `NeckVM`. */
export interface NeckLine {
  from: Point;
  to: Point;
}

/** One step of the pick order, from a note to the next; `last` ends at the last note and carries the arrowhead. */
export interface PickStep extends NeckLine {
  last: boolean;
}

/** The types of a lens in the order a guitarist reaches for them (UX-09b). Types are scales for a scale lens and chord types for the others. */
export interface TypeList {
  /** One tap each. */
  everyday: readonly Option[];
  /** The rest under plain headings; never one of the everyday types again. */
  groups: readonly { heading: string; options: readonly Option[] }[];
  /** The type in use. */
  value: string;
  /** How many types there are in all: "All 30 types". */
  count: number;
  /** Where the rest is: a chord's types are a chart of boxes, the others a list. */
  rest: "chart" | "list";
}

export interface ExploreCommands {
  /** Moves the lens on view to another root and keeps its type: C sharp m7, then D, gives D m7. A scale or a set of intervals takes the note as the neck's key. */
  setRoot(note: NoteName): void;
  /** Shows another type (a scale id, or a chord type) of the lens on view, on the same root. Refused for intervals. */
  setType(type: string): Outcome;
  /** Sets the neck's own key. Another screen's key is not touched. */
  setKey(tonic: NoteName, mode: KeyMode): void;
  /** Shows a chord by its name ("Am7") as the chord lens: what a chord under "Chords it fits" opens. Refused when the name is not a chord. */
  showChord(name: string): Outcome;
  /** Shows a lens of any of the five kinds. */
  setLens(choice: LensChoice): Outcome;
  /** Changes the position system. */
  setPositionSystem(system: PositionChoice): Outcome;
  /** The next (1) or previous (-1) position, round again at the ends. */
  stepPosition(direction: 1 | -1): void;
  /**
   * How many frets the neck has room for at the width it is drawn: a wide neck
   * shows that many frets, round the position, instead of stretching a few. The
   * session knows no pixels; 0 (the first state) frames the position as it did.
   */
  setRoom(frets: number): void;
  /** Moves the frets in view so that they start at `loFret`. */
  dragViewport(loFret: FretNumber): void;
  /** Hides or shows one degree of the lens. */
  toggleDegree(degree: DegreeLabel): Outcome;
  /** Shows every degree again. */
  showAllDegrees(): void;
  /** Sounds a note; with the designer on it also puts it down or takes it away. */
  auditionNote(string: StringNumber, fret: FretNumber): boolean;
  /** Sounds the lens from its beginning: a scale note by note, a chord as a strum, an interval from each string in turn. While it sounds, `hearing` is true. */
  auditionLens(): void;
  /** Stops the lens that sounds, at once (spec 04 section 3.2, "Hear it stops"); nothing when it is over. */
  stopLens(): void;
  /** Scale positions: shows or hides the next one along with the one on the neck. */
  setShowNext(on: boolean): void;
  /** Chord: keeps the shapes with this note lowest ("any", "1", "3"...; `LowestNote.options`) and goes to the first. */
  setLowestNote(value: string): Outcome;
  /** Chord: chooses the shape at this place of `ExploreState.voicings`, and sounds it. */
  pickVoicing(index: number): void;
  /** Chooses the next (1) or previous (-1) voicing of a chord lens. */
  stepVoicing(direction: 1 | -1): void;
  /** Chooses how the chord lens is shown, the neck or the chart; it counts when the chord lens is on, and the chart takes the chord designer away. */
  setChordView(view: ChordView): void;
  /** Chart: chooses this shape (`ChartShape.place`) of the chord of this type, on the chart's root, and sounds it as a strum. */
  showVoicing(quality: ChordQualityId, place: number): Outcome;
  /** Turns the chord designer on or off. */
  setDesigner(on: boolean): void;
  /** Clears the notes of the designer. */
  clearDesigner(): void;
  /** Triads: which three strings, or all of them. */
  setStringSet(strings: TriadStrings): Outcome;
  /** Triads: shows one of `shapes` alone, the others faint, and sounds it; the one that is shown already brings them all back. */
  pickTriad(index: number): void;
  /** Triads on one string set: practices one of `shapes` and the next one alone, back and forth; the change that is practiced already, or `null`, brings them all back. */
  pairTriads(first: number | null): void;
  /** Triads on all strings: which inversion is shown (0 root position). */
  setInversion(inversion: TriadInversion): Outcome;
  /** Arpeggio: numbers the notes of the shape in pick order, or goes back to the labels. */
  setPickOrder(on: boolean): void;
  /** Triads: color by inversion (on) or by chord tone (off). */
  setCompareInversions(on: boolean): void;
  /** Puts one interval on the neck with its root, and sounds it. */
  pickInterval(degree: DegreeLabel): Outcome;
  /** Sounds the interval from the string of that box; while they sound one after another, it goes on from there. */
  playInterval(place: number): void;
  /** Saves the lens under a name (its title when left out); it appears in the Library. */
  saveLens(name?: string): Outcome;
  /** Shows a saved lens. */
  openSavedLens(id: string): Outcome;
}

// ---------------------------------------------------------------------------
// Practice
// ---------------------------------------------------------------------------

/** Exercise settings, as the page calls them "How to play it" (UX-04a). */
export interface ExerciseChoice {
  pattern: ExercisePattern;
  rhythm: ExerciseRhythm;
  direction: ExerciseDirection;
  accent: AccentRule;
  picking: PickingStyle;
  legato: boolean;
  /** Diagonals: where the hand moves up or down a string it slides. */
  slides?: boolean;
  /** Only from the lowest root to the highest. */
  rootToRoot?: boolean;
}

/** What a drill through the keys moves from key to key. */
export type DrillThing =
  /** One note, the note being the key: every place it has, up the neck, or its place on one string. `pace` is notes to a beat. */
  | { kind: "note"; string?: number; pace: DrillPace }
  /** One kind of chord, or with `turn` one kind after another, a lap of the keys each. `pace` is beats to a chord. */
  | { kind: "chord"; quality: ChordQualityId; shape: DrillChordShape; turn?: boolean; pace: DrillPace }
  /** One kind of arpeggio in one CAGED shape, or in all of them up the neck in each key. */
  | { kind: "arpeggio"; quality: ChordQualityId; shape: CagedShape | "up"; pace: DrillPace }
  /** One scale in one position, the same system and number in every key, or with the position "up" in all of them up the neck. */
  | { kind: "scale"; scale: ScaleId; system: DrillSystem; position: string; pace: DrillPace }
  /** A blues lick, in the first box of each key. */
  | { kind: "lick" };

/** How a chord goes through the keys: all its CAGED shapes up the neck in each key, one barre shape with its root on the sixth or the fifth string, or in each key the shape nearest the last. */
export type DrillChordShape = "up" | "E" | "A" | "near";

/** Notes to a beat, or beats to a chord. */
export type DrillPace = 1 | 2 | 4;

/** How the neck is cut into the positions of a scale: five boxes, three notes a string, or the CAGED shapes. */
export type DrillSystem = "box" | "3nps" | "caged";

/** The order the keys come in: each a fourth above the last, each a fifth above, or each a half step above. */
export type DrillOrder = "fourths" | "fifths" | "half-steps";

/** What the player chose of a drill through the keys. */
export interface DrillChoice {
  thing: DrillThing;
  order: DrillOrder;
  /** The first key; `null` is the key of the app, wherever it is set. */
  start: NoteName | null;
}

/** A song from its chord sheet: its words, and where each chord stands over them. Chords are given by their place in the progression. */
export interface SongSheetState {
  /** Its id in the Library. */
  id: string;
  title: string;
  artist: string | null;
  /** The fret the sheet asks for a capo on; 0 for none. */
  capo: number;
  /** The tempo of the recording its chords were tapped along with, rounded; `null` until they were. */
  bpm: number | null;
  /** The song's own tempo, which is 100% of its speed: the tapped one, or the one a sample comes with; `null` where neither is known. */
  fullBpm: number | null;
  sections: readonly {
    /** "Verse 1"; empty for lines that stand before any heading. */
    name: string;
    /** Its chords: from the first, up to and not including `to`. The two are the same where it has none. */
    from: number;
    to: number;
    lines: readonly {
      from: number;
      to: number;
      /** The words, cut where a chord stands: it stands over the start of its piece. */
      pieces: readonly { text: string; chord: number | null }[];
    }[];
  }[];
}

/** One chord of the progression that is strummed in Practice. */
export interface StrumChordState {
  name: string;
  /** Its step in the key: I, IV, V7, or i, iv, bVI. */
  numeral: string;
  /** What is played for it when that is another chord: the triad of one with more notes ("Am" for Am7), or the nearest to one the app does not know; else `null`. */
  triad: string | null;
  /** Bars it lasts. */
  bars: number;
  /** Beats it lasts, in a song whose chords were tapped along with the recording; `null` where bars are counted. */
  beats: number | null;
  /** The way it is played in the preview, `null` when the chord cannot be played in this tuning. */
  diagram: ChordDiagramVM | null;
}

/**
 * What a drill is (UX-04a): a scale or arpeggio on the neck, strumming, one thing through the keys, or just a click.
 * Practice has one drill on its page at a time, and one Start for it.
 */
export type DrillKind = "scale" | "strumming" | "keys" | "click";

/** The drill on the page. */
export interface DrillState {
  kind: DrillKind;
  /** What the drill keeps its tempo and choices under on the device: one id for the same thing practiced. */
  id: string;
  /** Its name, the title of the page ("A minor pentatonic, box 1"). */
  title: string;
  /** Bars in one lap of it: the speed trainer counts laps in these. One for the click. */
  lapBars: number;
  /** Why Start is held back, in words; `null` when the drill can start. */
  problem: string | null;
}

/** The pages of Practice: what can be practiced, each on a page of its own. */
export type Topic = "scales" | "arpeggios" | "triads" | "chords" | "intervals" | "progressions" | "songs" | "metronome" | "keys";

/** A song of the Library that has a chord sheet. */
export interface SheetRow {
  id: string;
  title: string;
  artist: string | null;
}

/** A drill practiced before: what "Pick up again" lists. */
export interface RecentDrill {
  id: string;
  kind: DrillKind;
  title: string;
  /** The tempo it reached: the one it stopped at, or the one set when it did not climb. */
  tempo: number;
}

/** One entry of the history: a drill practiced, or minutes added by hand. */
export interface HistoryEntry {
  id: string;
  date: IsoDate;
  /** The drill's name, or what was written for a session by hand. */
  title: string;
  minutes: number;
  /** The tempo it started at and the one it ended at; `null` for a session by hand. */
  from: number | null;
  to: number | null;
  byHand: boolean;
  /** Whether what was practiced can be put on the page again. */
  opens: boolean;
}

/** How the tempo of one drill or song went, from the first day it was practiced to the last. */
export interface TempoLine {
  /** The entry it was practiced in last: opening that opens it. */
  entry: string;
  title: string;
  /** The tempo each day ended at, bpm, the first day first; never empty. */
  tempos: readonly number[];
  last: IsoDate;
  opens: boolean;
}

/** The drill through the keys as the page shows it. */
export interface KeysState {
  /** What was chosen; `start` is always a note. */
  choice: Omit<DrillChoice, "start"> & { start: NoteName };
  /** The notes a drill may start on, and the kinds of chord, arpeggio and scale to move. */
  roots: readonly { note: NoteName; label: string }[];
  chords: readonly Option<ChordQualityId>[];
  arpeggios: readonly Option<ChordQualityId>[];
  scales: readonly Option<ScaleId>[];
  systems: readonly Option<DrillSystem>[];
  /** The positions of the chosen scale in the chosen system, in the first key. */
  positions: readonly Option<string>[];
  /** The kinds of chord that come one after another in the chosen shape, in words; empty where they cannot. */
  turns: readonly string[];
  /** The strings of the neck by name, the lowest first. */
  strings: readonly Option<string>[];
  /** What was last chosen of each kind of thing, or what it opens on. */
  last: { readonly [K in DrillThing["kind"]]: Extract<DrillThing, { kind: K }> };
  /** Each step as it is named large, in the order played, one lap: a key, or a shape where a key has several; empty when the drill cannot be made. */
  names: readonly string[];
  /** The shape of each step as a box, for chords; empty for the rest. */
  diagrams: readonly ChordDiagramVM[];
  /** Which shape or position each step is, where a key has several; empty for the rest. */
  where: readonly string[];
  /** Why it cannot be made, in plain words; `null` when it can. */
  error: string | null;
}

export interface PracticeState {
  /** What sounds; `null` when nothing does. One thing sounds at a time. */
  playing: DrillKind | null;
  /** Why the last action was refused, in plain words; `null` when all is well. */
  message: string | null;
  /** The input that `message` is about (`minutes`, `focus` or `chord`), `null` when it is about no one input. */
  messageField: string | null;
  /** The tempo of the drill on the page, bpm; each drill keeps its own on the device. */
  tempo: number;
  /** The tempo the speed trainer had climbed to when the drill was stopped, to go on from; `null` when it did not climb, and once another tempo is set. */
  reached: number | null;
  /** The drill on the page. It is never empty: a first visit opens on A minor pentatonic, box 1, at 80 bpm. */
  drill: DrillState;
  /** What the color of a note on the neck stands for while the drill plays: the finger that plays it or its role, the triad it belongs to, the key of now or the next; `null` when the drill has no neck. */
  neckColors: "finger" | "role" | "triad" | "key" | null;
  /** Whose choice of labels the neck on the page follows. */
  labelGroup: LabelGroup;
  /** Whether its notes have fingers to name; those of an interval and of the whole neck have none. */
  fingered: boolean;
  /** Drills practiced before, most recent first, without the one on the page; at most five. */
  recent: readonly RecentDrill[];
  /** The page the drill is on. */
  topic: Topic;
  /** Whether what is on the page, just as it is set up, is among the saved practice; "held" while it cannot be saved, and `null` where there is nothing to save: the Metronome, and a song, which is among the songs. */
  kept: "saved" | "open" | "held" | null;
  /**
   * The saved practice the page was opened from or saved as: Save puts what is on the page in it. `named` is whether the
   * player gave it its title, and `next` is a name to offer for another one. `null` when it comes from none.
   */
  from: { title: string; named: boolean; next: string } | null;
  /** For the page all of them start from: the drills that were practiced last, the one that is set up now among them, and the last of each page. */
  hub: { recent: readonly RecentDrill[]; last: Readonly<Partial<Record<Topic, RecentDrill>>> };
  /** The songs of the Library that have a chord sheet, by title. */
  songs: readonly SheetRow[];
  /** A bar of clicks before the drill starts: the app's own count-in setting, which this switches between none and one bar. */
  countIn: boolean;
  /** The same setting as it is: how many bars. */
  countInBars: CountInBars;
  /** The click that goes with a scale or the keys. The strumming has none of its own; the click drill is the click. */
  click: boolean;
  metronome: {
    running: boolean;
    beatsPerBar: number;
    subdivision: Subdivision;
    /** Where the off-beat falls, 50 (straight) to 75 percent; only with two clicks a beat. */
    swing: number;
    /** One level per click, `beatsPerBar` times `subdivision`. */
    levels: readonly ClickLevel[];
    trainer: SpeedTrainer | null;
    silentBars: SilentBars | null;
    /** The drums: the beat that plays (`null` is none), those there are for so many beats in a bar, and whether the click sounds along. */
    drums: { beat: string | null; beats: readonly { value: string; label: string }[]; click: boolean };
    /** Stops by itself after this long, `null` for never. */
    timerSeconds: number | null;
  };
  exercise: {
    /** The lens the exercise runs over, in words. */
    lensTitle: string;
    /** The shapes that have a setting of their own: a diagonal can slide its shifts, the blues boxes can be run together. */
    shape: "diagonal" | "blues" | null;
    /** Blues boxes: the drill runs through all of them. */
    connected: boolean;
    choice: ExerciseChoice;
    /** Title, note count and bars, `null` when the lens is too small for the pattern (`error` says so). */
    summary: ExerciseVM | null;
    /** The first bars as tab: the `ribbon` and `span` of a still `TabRibbon`. */
    preview: { ribbon: TabRibbonVM; span: TickSpan } | null;
    error: string | null;
  };
  keys: KeysState;
  strumming: {
    /** Who plays along with a progression: the beat, those that go with the pattern, and each part with its level, 0 to 100. */
    band: {
      beat: string;
      beats: readonly Option<string>[];
      parts: readonly { part: BandPart; label: string; on: boolean; level: number }[];
    };
    /** The pattern of the page: a chord has its own, the progressions and the songs share one. */
    patternId: string;
    /** Every pattern, easiest first, with the "can play this" tick. */
    patterns: readonly { id: string; name: string; level: number; done: boolean; /** Its time signature, "4/4". */ meter: string; slotsPerBeat: number; /** Its strums, to be drawn small. */ slots: readonly StrumSlotVM[] }[];
    /** The pattern as arrows and counts, at rest: its `current` while sounding is {@link PracticeBeat.strumSlot}. */
    grid: StrumGridVM;
    /** True while the preview sounds. */
    sounding: boolean;
    /** The progression in the key. */
    progression: {
      /** The preset in use, one of `presets`; "own" for the one the player made. */
      presetId: string;
      /** What it is called over its chords: the preset without its steps, or that it is the player's. */
      name: string;
      /** The player has chords of their own while a preset is on the page. */
      ownWaits: boolean;
      /** The saved progressions, by title, and the one that is on the page under its title, if any. */
      saved: readonly { readonly id: string; readonly title: string }[];
      savedId: string | null;
      /** The presets: each with its name alone, and the step of every bar as the key has it. */
      presets: readonly (Option & { name: string; steps: readonly string[] })[];
      /** The song whose chords these are, with its words; `null` for a preset. */
      song: SongSheetState | null;
      /** Set while the player taps the chords of the song along with the recording; nothing of the app sounds then. */
      tapping: {
        /** The chord that was tapped last, `null` before the first tap. */
        at: number | null;
        /** The chord the next tap is for, `null` when it is for the end of the last chord. */
        next: number | null;
      } | null;
      /** The strumming's own key, as the drill keeps it. A song has the key its chords are in, and this one is not used. */
      key: KeyChoice;
      /** The key the chords are in, in words ("A major"). */
      keyLabel: string;
      /** What it is called in the player and in the library: the preset and its key. */
      title: string;
      /** The chords in order, one per bar; in a song one per change. */
      chords: readonly StrumChordState[];
      /** The same as boxes, each a chord and how many bars it lasts. Empty for a song. */
      boxes: readonly ProgressionBox[];
      /** The chords of the key, to add with one press. */
      palette: readonly { name: string; numeral: string }[];
      /** The circle of fifths, ring by ring from the outside, each from C: the chords of the key are the ones with a `chord`. */
      circle: readonly CircleWedge[];
      /** The bar, from 1, each chord begins in, how many bars there are, and the beats in one. */
      bars: { of: readonly number[]; count: number; beats: number };
      /** Index of the chord it starts from: the first, the one the player chose, or where it was paused. */
      startAt: number;
      /** How the chords are played, and what there is to choose. */
      shapes: ChordShapes & { stringSets: readonly { value: StringSet; label: string }[]; areas: readonly { value: NeckArea; label: string }[] };
      /** The name of the chord whose shape is pinned, with the others near it; `null` for none. */
      pinned: string | null;
      /** The part of the neck, by its first and last fret: that of the pinned shape where there is one. */
      area: { from: FretNumber; to: FretNumber };
      /** The neck the shapes are shown on: from the nut to past the highest part, and lying down whatever the setting. */
      neck: NeckVM;
      /** Why it cannot be played, in plain words; `null` when all is well. */
      error: string | null;
    };
  };
  /** Today, streak, 16-week heatmap, focus split, next note. */
  log: PracticeLogVM;
  /** The history, newest first: what the app logged by itself, and what was added by hand. */
  history: readonly HistoryEntry[];
  /** Minutes of each day that has any. */
  days: Readonly<Partial<Record<IsoDate, number>>>;
  /** The day it is now. */
  today: IsoDate;
  /** The tempo of everything that was practiced at one, the one practiced last first. A bare click is left out. */
  tempos: readonly TempoLine[];
}

/** What moves with the clicks. */
export interface PracticeBeat {
  /** Tempo in force, current beat, silent bar, trainer. `currentBeat` is `null` when stopped. */
  metronome: MetronomeVM;
  /** Index into `levels` of the click sounding now, `null` when stopped. */
  click: number | null;
  /** Bar of the metronome, 1-based; 0 when stopped. */
  bar: number;
  /** Whole seconds since start; stays after a stop. */
  elapsedSeconds: number;
  /** Slot of the strumming pattern sounding now, `null` when silent. */
  strumSlot: number | null;
  /** Index into the strummed progression's chords of the one sounding now, `null` when silent or when one chord is strummed. */
  strumChord: number | null;
  /** Beats that chord still lasts, the one that sounds counted, in a song whose chords were tapped; else `null`. */
  strumLeft: number | null;
  /** Index into the keys of a drill through the keys of the one sounding now, `null` when none sounds. */
  keyIndex: number | null;
  /** The count of a count-in that is heard now, from 1 in each bar of it; `null` when there is none. */
  counting: number | null;
  /** The tempo in force for whatever sounds, bpm: the speed trainer's step, or the tempo when there is none or nothing sounds. */
  tempo: number;
}

export interface PracticeCommands {
  /** Sets the practice tempo, 20 to 400 bpm. */
  setTempo(bpm: number): void;
  /** One tap of tap tempo; `atMs` is the event's `timeStamp` (now when left out). */
  tap(atMs?: number): void;
  /** Beats in a bar, 1 to 16. */
  setBeats(beatsPerBar: number): void;
  /** What the metronome of the Metronome page sounds like; every other click stays the plain one. At rest it is heard once, loud and then normal. */
  setClickSound(sound: ClickSound): void;
  /** A drum beat of the metronome by its id, or none. The eighths of the click swing as it does. */
  setDrumBeat(beat: string | null): void;
  /** Whether the click sounds along with the drum beat. Without it there are drums: the first beat, where none was chosen. */
  setDrumClick(on: boolean): void;
  /** Clicks per beat. */
  setSubdivision(subdivision: Subdivision): void;
  /** Swing in percent, 50 to 75. */
  setSwing(percent: number): void;
  /** Click `index` goes accent, normal, soft, silent, and round again. */
  cycleAccent(index: number): void;
  /** Speeds up by itself, `null` turns it off. */
  setTrainer(trainer: SpeedTrainer | null): void;
  /** Goes silent for some bars, `null` turns it off. */
  setSilentBars(bars: SilentBars | null): void;
  /** Stops by itself after so many seconds, `null` turns it off. */
  setTimer(seconds: number | null): void;
  /**
   * Starts the drill of `kind`, which is the one on the page: the strumming of the chord or the progression, the
   * exercise or the keys with their click, or the click alone. Whatever else sounded, the player included, stops. The
   * tempo, the speed trainer and the count-in apply to what plays.
   */
  start(kind: DrillKind): Outcome;
  /** Triads: goes on from one of their shapes, by its place in the list, while they sound. */
  playTriad(index: number): void;
  /** Goes on from one of the keys of the drill through the keys, by its place in the lap; starts it there when it is silent. */
  playKey(index: number): void;
  /** "Start something new": puts a drill of this kind on the page, as it was last set up, and stops what sounded. */
  changeDrill(kind: DrillKind): Outcome;
  /** "Pick up again": puts a drill practiced before on the page, with its own tempo and choices. */
  pickRecent(id: string): Outcome;
  /** Chooses what the drill through the keys moves, the order, the bars to a key or the first key; what is left out stays. */
  setKeys(choice: Partial<Omit<DrillChoice, "start">> & { start?: NoteName }): Outcome;
  /** Blues boxes: runs through all of them, one after another, or through one. */
  setConnectBoxes(on: boolean): void;
  /** A bar of clicks before the drill, or none. */
  setCountIn(on: boolean): void;
  /** The beat the drums and the bass play, one of `beats`. With neither on it brings the drums in. */
  setBeat(id: string): Outcome;
  /** Turns a part of the band on or off, or sets its level. The drums take the place of the click, which can be turned on again. */
  setBandPart(part: BandPart, patch: { on?: boolean; level?: number }): void;
  /** The click that goes with a scale, the keys or the strumming, on or off. */
  setClick(on: boolean): void;
  /** Puts what an entry of the history was about on the page again: the drill as it was left, or the song where it is played. */
  openEntry(id: string): Outcome;
  /** Takes one entry out of the history, with its minutes. */
  deleteEntry(id: string): Outcome;
  /** Stops whatever sounds. */
  stop(): void;
  /** Changes the exercise; what is left out stays. */
  setExercise(choice: Partial<ExerciseChoice>): void;
  /**
   * Saves what is on the page as it is set up, its tempo and its tuning with it, among the saved practice: in the one it
   * comes from, which can be undone, else as a new one. With a name it is always a new one. Nothing is added when it is there already.
   */
  save(name?: string): Outcome;
  /** Opens a saved progression. */
  openSavedProgression(id: string): void;
  /** Chooses a strumming pattern by id: on the page of a chord the chord's, everywhere else that of the progressions and the songs. */
  setPattern(id: string): Outcome;
  /** Sets the strumming's own key. The chords go along: a preset is made anew, the player's own move to another note and stay in another mode. No other screen's key is touched. */
  setStrumKey(tonic: NoteName, mode: KeyMode): void;
  /** Chooses the progression, one of `presets`, or "own" for the player's. A song is put away. */
  setStrumProgression(id: string): Outcome;
  /** Opens the page on the player's own progression, which is empty the first time. */
  openOwnProgression(): void;
  /** Adds a chord by its name ("Am7") at the end, or before the box at `at` (0-based); each press makes a box of its own. This and the commands after it change a preset into the player's own. */
  addProgressionChord(name: string, at?: number): Outcome;
  /** Takes the box at this place away. */
  removeProgressionChord(box: number): void;
  /** Puts the box at one place at another (0-based). */
  moveProgressionChord(box: number, to: number): void;
  /** How many bars the box lasts, 1 to 16. */
  setProgressionBars(box: number, bars: number): Outcome;
  /** The next shape of the chord in the box. */
  nextProgressionShape(box: number): void;
  /** Takes every chord away. It can be undone from the notice. */
  clearProgression(): void;
  /** Sets up what a page is for, as it was left there. Nothing changes when it is there already, and for the songs when none has been opened yet. */
  openTopic(topic: Topic): void;
  /** Goes to the chord at this index: what sounds goes on from there, and what does not waits there. While the song is tapped, the tapping begins there. */
  goToChord(chord: number): Outcome;
  /** Starts the progression from the chord at this index, at once when it sounds already; Start comes back to it until another is chosen. */
  startProgressionAt(chord: number): Outcome;
  /** Begins to take the taps of a song's chords, the first of them for the chord at this index. What sounds stops. */
  startTapping(from?: number): Outcome;
  /** One tap: the next chord begins now, or the last one ends. `atMs` is the event's `timeStamp` (now when left out). */
  tapChord(atMs?: number): void;
  /** Takes the last tap back. */
  undoTap(): void;
  /** Ends the tapping and keeps the lengths of the chords tapped so far. The tap for the end of the last chord does it too, and so does anything that starts or leaves. */
  finishTapping(): Outcome;
  /** Ends the tapping and keeps nothing of it. */
  cancelTapping(): void;
  /** Counts a tapped song in beats half (0.5) or twice (2) as fast: the chords last as long as before. */
  countSong(times: 0.5 | 2): Outcome;
  /** How the chords are played: full or as triads, on which strings, and where on the neck. What sounds goes on in the new shapes. */
  setProgressionShapes(patch: Partial<Omit<ChordShapes, "pin">>): Outcome;
  /** Pins the shape in the box: it stays, wherever its chord comes, and the other chords are in the shapes nearest to it. One is pinned at a time. */
  pinProgressionShape(box: number): Outcome;
  /** Lets go of the pinned shape: the chords are back in the part of the neck that was chosen. */
  unpinProgressionShape(): void;
  /** The common progressions that the chord on the neck is a chord of, with the shapes round the one that is held. None for a view that is not a chord. */
  progressionsWithChord(): readonly ProgressionFit[];
  /** Opens one of them on the page of the progressions, with the shape pinned. */
  playChordIn(fit: Pick<ProgressionFit, "presetId" | "key" | "pin">): Outcome;
  /** Ticks or unticks "can play this" for a pattern. */
  toggleDone(patternId: string): void;
  /** Opens the drill on the page in the player: its exercise, its strumming (the chord, or the progression; a song at the place and the tempo it has here) or its twelve keys. A click has nothing to open and is refused. */
  openInPlayer(): Outcome;
  /** Adds minutes of practice to a day, today when left out. */
  logSession(minutes: number, focus: string, date?: IsoDate): Outcome;
  /** The note to yourself for next time; an empty one clears it. */
  setNextSessionNote(note: string): void;
  /** Puts a link to this practice set-up on the clipboard. */
  copyLink(): Promise<Outcome & { link?: string }>;
  /** Opens a PDF of what is on the page, ready to print: the neck, the shapes and the tab in rows, or the chords and the bars to strum. A song and the click have none. */
  printLesson(): Outcome;
  /** Shows what a link describes; parts of it that cannot be read keep their current value. */
  openLink(code: string): Outcome;
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

/** One row of the library. `LibraryItemVM` covers imported songs only (it needs a file format), so the row is spelled out here. */
export interface LibraryRow {
  id: string;
  kind: ItemKind;
  title: string;
  artist: string | null;
  /** What it came from, in words: "Guitar Pro", "Progression". */
  source: string;
  /** The name of the file of a song: what tells two versions of it apart. */
  file?: string;
  bestBpm: number | null;
  lastPlayed: IsoDate | null;
  /** True when the import found something the player should know of the track that is played, in more than a few bars. */
  warning: boolean;
  /** True for a song whose file has a broken rhythm (doubts.ts): most of its notes are lost when it is played. */
  broken?: boolean;
  /** The day it was added; left out for a saved view, which keeps none. */
  added?: IsoDate;
  /** True for a song that is a chord sheet: it opens in Practice. */
  sheet?: boolean;
  /** True for a tab whose file has no timing: it scrolls without a sound. */
  silent?: boolean;
  /** The chords of a chord sheet, each once, in the order they come. */
  chords?: readonly string[];
  /** The tempo something was saved at, bpm; left out for a song, and for a saved view, which has none. */
  tempo?: number;
  /** The frets something saved is held to; left out where it goes all over the neck. */
  frets?: { readonly from: number; readonly to: number };
  /** The chords of a saved progression in the order they are played, one that goes on for several bars named once. */
  changes?: readonly string[];
  /** True for the demo piece that comes with the app (UX-05a): it is marked, and it can be deleted. */
  demo?: boolean;
  /** The bar the player stopped at (counted from 1) when this was the last piece open in Play, past the first bar; else `null`. */
  stoppedAt?: number;
  /** A song's bookmarks, by bar; left out when it has none. */
  bookmarks?: readonly RowBookmark[];
  /** The sections of a song whose file names them. */
  sections?: readonly SongSection[];
  /** Set on the entry that stands for several items deleted together (UX-13d): how many can still be put back. */
  count?: number;
}

/** What the front page names of the Library: the songs played last, and what was saved last with the count of all of it. */
export interface LibraryFront {
  readonly songs: readonly Pick<LibraryRow, "id" | "title" | "source" | "stoppedAt">[];
  readonly saved: LibraryFront["songs"];
  readonly savedCount: number;
}

/** Something that was deleted and waits to be put back or to go for good. */
export interface DeletedRow {
  /** As it was in the list. */
  row: LibraryRow;
  /** The day it was deleted. */
  on: IsoDate;
  /** The day it goes for good. */
  until: IsoDate;
}

/** One place on the circle of fifths. */
export interface CircleWedge {
  /** Outside to inside: a major chord, its relative minor, the diminished chord on the major's seventh note. */
  ring: "major" | "minor" | "dim";
  /** Where on the ring: 0 is C at the top, and each step clockwise is a fifth up. */
  at: number;
  /** What is printed on it: "F", "Dm", "B°". */
  text: string;
  /** The chord in words: "F major". */
  words: string;
  /** The chord of the key that stands here, as its chip spells it; `null` when the key has none. */
  chord: { name: string; numeral: string } | null;
  /** True for the key's own chord. */
  home: boolean;
  /** The key a press moves to, spelled as the Key list spells it; `null` for a chord of the key and for a diminished one. */
  moveTo: { tonic: NoteName; mode: "ionian" | "aeolian" } | null;
}

/** One box of the progression on the page: a chord, for as many bars as it stands. */
export interface ProgressionBox {
  /** Index of its first bar among `chords`. */
  from: number;
  bars: number;
  name: string;
  numeral: string;
  /** As in {@link StrumChordState}. */
  triad: string | null;
  diagram: ChordDiagramVM | null;
  /** The shape in use and how many there are to go through, counted from 1; `null` where there is one at most. */
  shape: { at: number; of: number } | null;
  /** Its shape is the pinned one. */
  pinned: boolean;
  /** Scales that fit the chord, best first. */
  scales: readonly string[];
}

/** The pages of the library: the songs, and the progressions, exercises and views saved while practicing. */
export type Shelf = "songs" | "saved";

/** One of the player's own lists of songs. */
export interface SongList {
  id: string;
  name: string;
  /** The songs in it, each by its `songKey`: every version of a song is in a list, or none is. */
  songs: ReadonlySet<string>;
}

/** What the songs can be ordered by: added last, played last, title, artist. */
export const SONG_SORTS = ["added", "played", "title", "artist"] as const;
export type SongSort = (typeof SONG_SORTS)[number];
/** The same for what was saved while practicing, which has no artist. */
export const SAVED_SORTS = ["added", "played", "title"] as const;
export type SavedSort = (typeof SAVED_SORTS)[number];

export interface LibraryState {
  /** `loading` until the saved library has been read. */
  status: "loading" | "ready";
  /** The demo piece (UX-05a): its id, and whether it is in the Library now (it can be deleted, and brought back). */
  demo: { id: string; here: boolean; /** Whether everything that comes with the app is in the Library, the chord sheet as well. */ all: boolean; /** The chord sheet that comes with it, likewise. */ sheet?: { id: string; here: boolean } };
  /** Rows that match the search and kind: the songs in the order of `sort`, what was saved in that of `savedSort`. */
  rows: readonly LibraryRow[];
  /** Items in the library before searching. */
  total: number;
  /** The two pages the items are on, before searching: the songs, and what was saved while practicing. `last` holds a few of them to go on with: the player's own songs played last (the demo piece is not one), and what was saved last. `all` is everything on the page, newest first. */
  shelves: Readonly<Record<Shelf, { count: number; last: readonly LibraryRow[]; all: readonly LibraryRow[] }>>;
  /** The `last` of the shelves for the front page; until the Library is read, as they were on the last visit. */
  front: LibraryFront;
  /** How many items of each page the search finds, whatever kind is shown. `near`: none has the words as they are typed, and these are but for a wrong letter. */
  matches: Readonly<Record<Shelf, { count: number; near: boolean }>>;
  /** When a search finds nothing on a page: the items there with the names nearest to what was typed, best first, at most three. Empty otherwise. */
  closest: Readonly<Record<Shelf, readonly LibraryRow[]>>;
  /** What was deleted last since the page opened, for its Undo: one item, or the one entry of several deleted together. `null` when there is none, or all of it is back. */
  removed: LibraryRow | null;
  /** Everything that was deleted and can still be put back, last deleted first. It waits 30 days, on this device. */
  deleted: readonly DeletedRow[];
  search: string;
  /** The kind shown, `null` for all. */
  kind: ItemKind | null;
  /** What the songs are ordered by; kept on this device. */
  sort: SongSort;
  /** The player's lists, in the order they were made. */
  lists: readonly SongList[];
  /** Ids of what was played, last played first: it tells the items of one day apart. */
  lately: readonly string[];
  /** The id of the list that is shown, `null` for every song; kept on this device. The rows are not narrowed to it: the page does that, as it does with its other filters. */
  list: string | null;
  /** Whether that order is turned around: the oldest first, the one played longest ago, Z to A. */
  turned: boolean;
  /** What the saved practice is ordered by, and whether that is turned around; kept on this device, apart from the songs' own. */
  savedSort: { readonly sort: SavedSort; readonly turned: boolean };
  /** Why the last action was refused, in plain words; `null` when all is well. */
  message: string | null;
  /** The import in progress: format, tracks, report; `fileName` is `null` when there is none. */
  importing: { fileName: string | null; vm: ImportVM; canAccept: boolean; saving: boolean };
}

/** A file as the browser hands it over (a `File` fits). */
export interface FileLike {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface LibraryCommands {
  /** Filters the list by title, artist and the names of bookmarks. */
  setSearch(text: string): void;
  /** Orders the songs, the usual way around or `turned`. */
  setSort(sort: SongSort, turned?: boolean): void;
  /** The same for what was saved while practicing. */
  setSavedSort(sort: SavedSort, turned?: boolean): void;
  /** Shows one of the lists, or every song with `null`. */
  showList(id: string | null): void;
  /** Makes a list, with the songs of these items in it. With `note` a note says so, with an Undo. */
  addList(name: string, ids?: readonly string[], note?: boolean): Outcome & { id?: string };
  /** Puts the songs of these items into the list with this name, which is made when there is none. */
  fillList(name: string, ids: readonly string[]): Outcome & { id?: string };
  renameList(id: string, name: string): Outcome;
  /** Deletes a list, never the songs in it, with a note and its Undo. */
  deleteList(id: string): Outcome;
  /** Puts the songs of these items into a list, every version of each, or takes them out. With `note` a note says so, with an Undo. */
  putInList(id: string, ids: readonly string[], into: boolean, note?: boolean): Outcome;
  /** Shows one kind, or all with `null`. */
  setKind(kind: ItemKind | null): void;
  /** Opens an item: a lens and a chord sheet in Practice, anything else in the player. */
  openItem(id: string): Promise<Outcome>;
  /** Removes an item and its practice figures. For 30 days it can be put back: see `deleted`. */
  deleteItem(id: string): Promise<Outcome>;
  /** Puts a deleted item back with its file, its practice figures and its place in the list; with the id of `removed`, all that were deleted together. */
  restoreItem(id: string): Promise<Outcome>;
  /** Deletes for good what waits among the deleted items: nothing brings it back. It makes room on the device. */
  forgetDeleted(ids: readonly string[]): Promise<Outcome>;
  /** Puts the demo piece into the Library again after it was deleted (UX-05a); nothing happens when it is there. */
  bringBackDemo(): Promise<Outcome>;
  /** Renames an item. `artist` is for a song: empty takes it away, left out it stays. */
  renameItem(id: string, title: string, artist?: string): Promise<Outcome>;
  /** The same name for several items: the versions of a song stay one song. */
  renameItems(ids: readonly string[], title: string, artist?: string): Promise<Outcome>;
  /** Saves an item as a file: a song as the file it came from, anything else as JSON. */
  exportItem(id: string): Promise<Outcome>;
  /** Reads a file and shows its tracks and report; nothing is added yet. What the folders it was in say it is called comes before its own names. */
  importFile(file: FileLike, folder?: FolderNames): Promise<Outcome>;
  /** Chooses the track to play. */
  chooseTrack(trackId: string): void;
  /**
   * Adds the file that was read to the library, and says so in a note with Undo ("Added X to your Library").
   * `open` also opens it in Play, and Undo goes back to where the player was; `quiet` says nothing, for a run of files that
   * are told about once with `noteAdded`.
   */
  acceptImport(how?: "open" | "quiet"): Promise<Outcome & { id?: string }>;
  /** The one note for files added quietly: "Added 3 files to your Library", with an Undo that takes them all out. */
  noteAdded(ids: readonly string[]): void;
  /** Forgets the file that was read. */
  cancelImport(): void;
  /**
   * The item in the Library that holds the same bytes as this file (UX-13c), or `null`. Reads the file only when something
   * in the Library has its size. Waits for the hashes of items stored before there were any.
   */
  findSame(file: FileLike): Promise<{ id: string; title: string } | null>;
  /** The hash of every file in the Library; waits like `findSame`. */
  fingerprints(): Promise<ReadonlySet<string>>;
  /** The items whose files have these hashes, as `fingerprints` gives them. */
  itemsWith(hashes: readonly string[]): readonly string[];
  /** False once the storage refused the last write for lack of room (UX-13c): a run of adding stops there. */
  hasRoom(): boolean;
  /** The one note for a folder: "Added 210 files to your Library. 4 could not be read.", with an Undo that takes the files out. Nothing for no file. */
  noteFolderAdded(ids: readonly string[], unread: number): void;
  /** Removes several items at once (UX-13d): put back whole by one `restoreItem` of the id it answers with, or one by one, with one note and its Undo. */
  deleteItems(ids: readonly string[]): Promise<Outcome & { id?: string }>;
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

/** The layout classes of 04 sections 3 and 3.1: `narrow` (under 600 px wide) is not laid out at all, the shell shows one screen asking to turn or widen the window (CX-07). */
export type LayoutClass = "narrow" | "stand" | "hand-landscape" | "desk";

/** What a key does. */
export type KeyAction =
  | "toggle-play"
  | "advance"
  | "back"
  | "faster"
  | "slower"
  | "loop-bar"
  | "toggle-stage";

/** One line of the hands-free key map. */
export interface KeyBinding {
  action: KeyAction;
  /** `KeyboardEvent.key` values that trigger it. */
  keys: readonly string[];
  /** The keys in words, for the settings sheet. */
  keyLabel: string;
  /** What it does, in words. */
  label: string;
  /** The screens it works on. */
  screens: readonly Screen[];
}

/** A key press as the dispatcher needs it. */
export interface KeyPress {
  key: string;
  repeat: boolean;
  /** True with Ctrl, Alt or Command held: those belong to the browser. */
  modified: boolean;
  /** Where the focus is: `text` is a field, list or slider and takes every key; `control` is a button or link and keeps Space and Enter; `none` anything else. */
  focus: "text" | "control" | "none";
}

export interface ShellState {
  /** The destination on screen. */
  screen: Screen;
  /** Decided here and only here, from the window's width as the text has it (enlarged text takes a narrower class). */
  layout: LayoutClass;
  /** The window's size in CSS pixels: the screens read it here and do not measure the window themselves. */
  window: { width: number; height: number };
  /**
   * The instrument on show (UX-02a: tuning and capo are set in Settings, and every neck says so when it is not
   * standard). There is no key here: each screen owns its own.
   */
  instrument: {
    /** "Standard", "Drop D". */
    tuningLabel: string;
    capo: number;
    /** "Drop D, capo 2"; "Standard" with no capo. */
    words: string;
    /** True for standard tuning with no capo: nothing to tell beside a neck. */
    standard: boolean;
    /** Tuning presets, and the current one when it is a preset. */
    tunings: readonly Option<TuningId>[];
    tuningId: TuningId | null;
    /** Open strings from string 1 (highest) with their note names. */
    strings: readonly { string: StringNumber; note: string }[];
    /** True while Play shows the track's own instrument, which cannot be changed here. */
    locked: boolean;
    /** Your own tuning and capo, in words: what Play gives back after a song's own. */
    ownWords: string;
    /** True when your own strings and capo are the ones on show. */
    ownSame: boolean;
  };
  /** True while the Settings sheet is open: a readout beside a neck can open it. */
  settingsOpen: boolean;
  /** True while the sheet with the backup is open: the Songs page opens it. */
  backupOpen: boolean;
  /**
   * The settings sheet. Note-name spelling and metronome sound (04 section
   * 5.5) are left out: the profile has no field for them, and there is one
   * click sound.
   */
  settings: { handedness: Handedness; latencyMs: number; /** What the notes on a neck say, for held shapes and songs and for runs of notes. */ labels: Readonly<Record<LabelGroup, LabelMode>>; shortcutKeys: ShortcutKeys; theme: ThemeChoice };
  /** Tap-along measurement of the sound delay. */
  calibration: {
    running: boolean;
    taps: number;
    /** Taps still needed before it can be finished. */
    tapsNeeded: number;
    /** The offset it suggests, once measured. */
    suggestedMs: number | null;
    message: string | null;
  };
  /** The one message on screen, large and centered; `null` when there is none. `id` changes with every message. */
  /** `large` for what a pedal or a key did, to be read from where the player sits. */
  toast: { id: number; text: string; undo?: boolean; large?: boolean } | null;
  /** Heard only: a change that everyone who can see the screen already sees (Stage on or off). Not shown; the shell puts it into its status line. `id` changes with every one. */
  said: { id: number; text: string } | null;
  /** What to tell the player when nothing can be saved here; `null` when saving works. */
  storageNotice: string | null;
  /** True while the short-window notice (CX-08) is to show: the window is under 450 px tall and not narrow, and this device has not had OK pressed. */
  shortNotice: boolean;
  /** What the app opened on after a bare address (UX-07b), in one line, until the player starts over, dismisses it or goes to another screen; `null` when nothing was restored. */
  restored: { screen: Screen; text: string } | null;
  /**
   * `locked` while something is meant to sound (the player or the metronome is
   * running) and the browser is still holding the sound back, whether it has
   * not been allowed yet or the system suspended it later. Otherwise `ready`.
   */
  sound: "ready" | "locked";
  /** The keys that work with the `shortcutKeys` setting. */
  keyMap: readonly KeyBinding[];
}

/** What a saved copy holds, in numbers. */
export interface CopyHolds {
  savedOn: IsoDate;
  songs: number;
  bookmarks: number;
  /** Progressions, exercises and views: what the Saved page lists. */
  saved: number;
  bestTempos: number;
  /** Entries in the history. */
  sessions: number;
  /** Songs whose own file is not in it, because it could not be read. */
  withoutFile: number;
  /** Items in it that made no sense and are left out. */
  unread: number;
}

export interface ShellCommands {
  /** Goes to a destination. */
  openScreen(screen: Screen): void;
  /** Opens the Settings sheet (from the top bar, or from the readout beside a neck that is not in standard tuning). */
  openSettings(): void;
  closeSettings(): void;
  /** Opens the sheet that backs everything up to a file, or puts a backup back. */
  openBackup(): void;
  closeBackup(): void;
  /** Sets the tuning to a preset. */
  setTuning(id: TuningId): Outcome;
  /** Raises or lowers one string by semitones. */
  tuneString(string: StringNumber, semitones: number): Outcome;
  /** Capo fret, 0 to 12. */
  setCapo(fret: number): Outcome;
  /** What the markers say. */
  setLabelMode(labels: LabelMode, group: LabelGroup): void;
  /** Mirrors the neck for left-handed players. */
  setHandedness(handedness: Handedness): void;
  /** Sound delay, -300 to 300 ms. */
  setLatency(ms: number): void;
  /** All shortcut keys, or only Space and the pedal keys. */
  setShortcutKeys(keys: ShortcutKeys): void;
  /** Light, dark, or as the device is set. */
  setTheme(theme: ThemeChoice): void;
  /** Starts the click to tap along with. */
  startCalibration(): void;
  /** One tap; `atMs` is the event's `timeStamp`. */
  tapCalibration(atMs: number): void;
  /** Ends the measurement and suggests an offset. */
  finishCalibration(): Outcome;
  /** Ends the measurement without a result. */
  cancelCalibration(): void;
  /** Uses the suggested offset. */
  applyCalibration(): void;
  /** Saves everything as one file: the songs with their files and bookmarks, what was saved, the history, the settings. Answers with what is in it. */
  saveCopy(): Promise<{ ok: true; holds: CopyHolds } | Extract<Outcome, { ok: false }>>;
  /** What is in a file that was saved here, before anybody is asked to replace anything; `null` for one from before there were songs in them. */
  checkCopy(file: FileLike): Promise<{ ok: true; holds: CopyHolds | null } | Extract<Outcome, { ok: false }>>;
  /**
   * Puts everything in a saved copy back. The settings and the history are replaced, and so is a song or a saved item that
   * is in both; what only this device has stays. Nothing changes when the file cannot be read or there is no room for it.
   */
  loadCopy(file: FileLike): Promise<Outcome>;
  /** Puts the screen that was restored (UX-07b) back to a beginning: Play to where the piece starts, at full speed with no loop, Practice to A minor pentatonic, box 1. Takes the line about the restore away. */
  startOver(): void;
  /** Takes the line about the restore away and leaves everything as it is. */
  dismissRestored(): void;
  /** OK on the short-window notice (CX-08): it is gone and does not come back on this device. */
  dismissShortNotice(): void;
  /** Takes the message away. */
  dismissToast(): void;
  /** Holds the message's timer while it is hovered or has focus inside, and starts it again, in full, when it is let go (WCAG 2.2.1). */
  holdToast(on: boolean): void;
  /** Undoes what the note says was done (UX-12b): an added file is taken out again, and the player goes back to where they were. */
  undoToast(): Promise<Outcome>;
  /** Runs what a key is bound to; true when it did something (the caller then stops the browser's own action). */
  pressKey(press: KeyPress): boolean;
  /** What Space does on the drill page that is open; `null` when it closes. */
  setDrillKey(toggle: (() => void) | null): void;
  /** Asks the browser to let the sound through; call it from a tap. */
  unlockSound(): void;
}

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

export type PlayFacade = Facade<PlayState, PlayCommands> & {
  /** What moves with every frame, `null` when nothing is loaded. */
  readonly frame: Live<PlayFrame | null>;
};
export type ExploreFacade = Facade<ExploreState, ExploreCommands>;
export type PracticeFacade = Facade<PracticeState, PracticeCommands> & {
  /** What moves with the clicks. */
  readonly beat: Live<PracticeBeat>;
  /**
   * The exercise on the neck and in the tab: at rest as it opens (the first bars, nothing sounding), while it plays as
   * it sounds, the same picture the player draws. `null` when the exercise cannot be made.
   */
  readonly frame: Live<PlayFrame | null>;
};
export type LibraryFacade = Facade<LibraryState, LibraryCommands>;
export type ShellFacade = Facade<ShellState, ShellCommands> & {
  /** True for a moment at each calibration click, to film against the speaker. */
  readonly flash: Live<boolean>;
};

/** The pages for who has just begun, by their part of the address. */
export type BasicsPage = "first-chords" | "first-scales" | "how-to-practice" | "first-songs";

// ---------------------------------------------------------------------------
// The tuner

export interface TunerState {
  /** Whether it listens; or why it cannot: the address is not a secure one, the player or the browser said no, or no microphone was found. */
  mic: "off" | "asking" | "on" | "insecure" | "refused" | "none";
  /** The open strings, the thickest first, and whether each was heard in tune. */
  strings: readonly { string: StringNumber; note: string; tuned: boolean }[];
  /** The string whose tone sounds again and again until it is stopped. */
  sounding: StringNumber | null;
  /** The string that is heard, or was played last. */
  at: StringNumber | null;
  /** How far it is off, in hundredths of a fret: under 0 is too low. `null` while nothing is heard. */
  cents: number | null;
  says: "low" | "high" | "in" | null;
}

export interface TunerCommands {
  /** Asks for the microphone and listens, in answer to a press. What else sounds stops. */
  listen(): Promise<void>;
  /** Closes the microphone and forgets which strings were in tune. */
  stop(): void;
  /** Sounds an open string as it should be, to tune by ear, on and on until the same string is pressed. Needs no microphone; one that listens waits until the tone has stopped. */
  play(string: StringNumber): void;
}

export type TunerFacade = Facade<TunerState, TunerCommands>;

// ---------------------------------------------------------------------------
// The band to play over

/** The players that can be turned off. */
export type JamPart = "drums" | "bass" | "keys" | "guitars";
export type JamStyle = "ballad" | "rock" | "shuffle" | "funk";
export type JamShow = "scale" | "triads";
/** Which note of the next chord to land on. */
export type JamLand = "root" | "third" | "closest";
export type JamNames = "notes" | "steps";

/** A place on the neck. */
export interface JamSpot {
  string: StringNumber;
  fret: FretNumber;
}
/** A note to play now: the root of the chord that sounds, another note of it, or one of the scale; `coming` is one of the next chord's triad. */
export type JamNote = JamSpot & { is: "root" | "chord" | "scale" | "coming"; label: string | null };
export interface JamMove {
  from: JamSpot;
  to: JamSpot;
}

/** Whose turn it is where solos are traded: the guitar of the band, or the one who plays over it. */
export type JamWho = "band" | "you";

export interface JamNeckState {
  /** From the nut to fret 15. */
  neck: NeckVM;
  /** The frets of the box. */
  from: FretNumber;
  to: FretNumber;
  notes: readonly JamNote[];
  /** The same scale on the rest of the neck. */
  elsewhere: readonly JamSpot[];
  /** Where to land on the next chord, in the last bar before it; `held` is one that sounds well now too. */
  goals: readonly (JamSpot & { label: string; held: boolean })[];
  moves: readonly JamMove[];
  /** The places the guitar of the band plays in this turn, each once. */
  solo: readonly JamSpot[];
  /** The same in words. */
  words: string;
}

export interface JamState {
  /** `loading`: it starts as soon as the band's sounds are there. */
  playing: "no" | "loading" | "yes";
  /** Why it does not play. */
  problem: string | null;
  style: JamStyle;
  styles: readonly Option<JamStyle>[];
  /** What is played, and the key: "Ballad in A minor". */
  title: string;
  tonic: NoteName;
  minor: boolean;
  tonics: readonly { note: NoteName; label: string; on: boolean }[];
  /** "A minor". */
  keyLabel: string;
  progressions: readonly Option<string>[];
  progression: string;
  tempo: number;
  parts: Readonly<Record<JamPart, boolean>>;
  /** Solos are traded, rather than the whole song played. */
  solos: boolean;
  /** The lick the band's guitar plays in its turns, where it was brought here; `null` for solos of its own. */
  lick: string | null;
  /** Whose turn it is and in how many beats it changes, where solos are traded. */
  turn: { who: JamWho; beats: number } | null;
  /** Of this round, a bar each: a bridge has its own. */
  chords: readonly { name: string; numeral: string; notes: string }[];
  /** The rounds from the top, and how full each is, of 100. */
  form: readonly { name: string; full: number }[];
  /** Where it is: the round, the chord, and the beat of its bar, all from 0. */
  at: { round: number; chord: number; beat: number };
  /** The next chord that is another one, in how many beats it comes, and its place among the chords: `null` where it is in a round that has others. */
  next: { chord: number | null; name: string; beats: number };
  /** The scale of the next round where it is another one, in the last two bars before it. */
  soon: string | null;
  show: JamShow;
  land: JamLand;
  names: JamNames;
  /** The box, from 1, and how many there are; 0 where the scale has none on these strings. */
  box: number;
  boxes: number;
  /** The next box with every round. */
  boxMoves: boolean;
  /** What the neck shows: "A minor pentatonic, box 1, frets 5 to 8". */
  heading: string;
  /** `null` where the scale has no box on these strings. */
  neck: JamNeckState | null;
}

export interface JamCommands {
  /** Starts the band from where it stands. The first time its sounds are loaded; the promise is there when it plays, or does not. */
  start(): Promise<void>;
  /** Stops it where it is. */
  pause(): void;
  backToStart(): void;
  /** From its top, at the tempo and with the chords it opens on, in the same key. */
  setStyle(style: JamStyle): void;
  /** Trades solos, or plays the whole song, from the top. */
  setSolos(on: boolean): void;
  /** The band's guitar plays solos of its own again. */
  dropLick(): void;
  setKey(tonic: NoteName, minor: boolean): void;
  setProgression(id: string): void;
  /** 40 to 200. */
  setTempo(bpm: number): void;
  setPart(part: JamPart, on: boolean): void;
  /** Goes to a chord of this round, or to a round. */
  toChord(index: number): void;
  toRound(index: number): void;
  setShow(show: JamShow): void;
  setLand(land: JamLand): void;
  setNames(names: JamNames): void;
  setBox(box: number): void;
  setBoxMoves(on: boolean): void;
}

export type JamFacade = Facade<JamState, JamCommands> & {
  /** How far it is at this moment, in beats: `round` into this round, and `left` to the next chord that is another one; `solo` is the place of the note the guitar of the band plays, by its number in the neck's `solo`. For what moves with every frame. */
  now(): { round: number; left: number; solo: number | null };
};

// ---------------------------------------------------------------------------
// Licks and technique: short pieces for one guitar

/** The pages of Practice that are about playing something, rather than about a thing on the neck; by what they are in the address. */
export type PracticePlace = "jam" | "licks" | "technique";

export type LickLevel = "easy" | "medium" | "hard";
/** The box a lick is played in: 1 as it is written, or the same notes a string lower (3) or higher (4). */
export type LickPlace = 1 | 3 | 4;
export type ExerciseKind = "Warm-up" | "Picking" | "Hammer-ons and pull-offs" | "Slides and vibrato" | "Bends";
/** A finger of the left hand. */
export type RiffFinger = 1 | 2 | 3 | 4;

/** What stands on a place of the neck: the root of the piece, another note of it, the scale round it, or a finger. */
export type RiffMark = JamSpot & { is: "root" | "note" | "scale" | RiffFinger; label: string };

/** The neck of a short piece. */
export interface RiffNeck {
  neck: NeckVM;
  /** The frets that are shaded. */
  from: FretNumber;
  to: FretNumber;
  marks: readonly RiffMark[];
  /** The scale on the rest of the neck. */
  elsewhere: readonly JamSpot[];
  /** Where the piece is played, each place once. */
  places: readonly JamSpot[];
  /** The same in words. */
  words: string;
}

/** How far a short piece is at this moment: along its tab, from 0 to 1, and the numbers of the places that sound and that come next. */
export interface RiffNow {
  x: number;
  now: readonly number[];
  next: readonly number[];
}

/** One lick by itself, or a blues with licks in it. */
export type LicksPage = "one" | "solo";
/** After the guitar: with it each time, or the guitar and the player in turns. */
export type LickAfter = "along" | "turns";

export interface LicksState {
  playing: "no" | "loading" | "yes";
  /** Why it does not play. */
  problem: string | null;
  page: LicksPage;
  /** What is played: "Bend and fall in A", "Solo in A". */
  title: string;
  tonic: NoteName;
  tonics: readonly { note: NoteName; label: string; on: boolean }[];
  levels: readonly Option<LickLevel>[];
  level: LickLevel;
  /** The licks of that level; `on` is the one that is shown. */
  cards: readonly { id: string; name: string; why: string; /** Its notes, along the lick from 0 to 1 and by their strings in box 1: a small picture of it. */ dots: readonly { x: number; string: StringNumber }[]; on: boolean }[];
  /** The lick that is shown; `null` in a part that is the player's. */
  lick: { id: string; name: string; why: string } | null;
  places: readonly Option<LickPlace>[];
  place: LickPlace;
  after: LickAfter;
  names: JamNames;
  tempo: number;
  /** Beats until it starts, while it counts in. */
  count: number | null;
  /** Whose turn it is and in how many beats it changes, where there are turns. */
  turn: { who: JamWho; beats: number } | null;
  /** The blues: its parts of two bars, each with a lick or the player's own. `now` is the one that sounds. */
  parts: readonly { bars: string; chords: string; lick: string | null; chosen: boolean; now: boolean }[];
  /** The band plays under the solo, rather than a click. */
  band: boolean;
  /** "Bend and fall, frets 5 to 8". */
  heading: string;
  neck: RiffNeck;
  /** `null` in a part that is the player's. */
  tab: TabRibbonVM | null;
  /** The strings are not tuned as far apart as these shapes need: a usual guitar is shown. */
  otherGuitar: boolean;
  /** What is set up here is among the saved practice. */
  saved: boolean;
}

export interface LicksCommands {
  start(): Promise<void>;
  pause(): void;
  setPage(page: LicksPage): void;
  setLevel(level: LickLevel): void;
  /** Shows a lick; in a solo it goes into the chosen part. */
  setLick(id: string): void;
  setKey(tonic: NoteName): void;
  setPlace(place: LickPlace): void;
  setAfter(after: LickAfter): void;
  setNames(names: JamNames): void;
  /** 40 to 200. */
  setTempo(bpm: number): void;
  setBand(on: boolean): void;
  /** Chooses a part of the solo; one that plays goes on from there. */
  toPart(index: number): void;
  /** Takes the lick out of the chosen part. */
  leavePart(): void;
  /** Opens the band in the same key, with its guitar on this lick and the player in turns. */
  jamWithIt(): void;
  /** Keeps it with the saved practice. */
  save(): Outcome;
}

export type LicksFacade = Facade<LicksState, LicksCommands> & { now(): RiffNow };

/** One exercise by itself, or one of each kind in a row. */
export type TechniquePage = "one" | "row";

/** What the bend that is heard is like. */
export type BendSays = "low" | "right" | "high";

export interface TechniqueState {
  playing: "no" | "loading" | "yes";
  problem: string | null;
  page: TechniquePage;
  title: string;
  kinds: readonly { kind: ExerciseKind; exercises: readonly { id: string; name: string; best: number | null; on: boolean }[] }[];
  exercise: { id: string; name: string; kind: ExerciseKind; why: string };
  /** The fret the hand starts at, and the ones it can. */
  fret: FretNumber;
  frets: readonly FretNumber[];
  names: "fingers" | "notes";
  tempo: number;
  /** The fastest it was clean, and a speed worth reaching. */
  best: number | null;
  goal: number;
  count: number | null;
  heading: string;
  neck: RiffNeck;
  tab: TabRibbonVM;
  /** The strokes of the pick over the tab. */
  strokes: readonly { x: number; down: boolean }[] | null;
  /** For a bend: whether the guitar is listened to, and what was heard of the last one. */
  bend: { mic: TunerState["mic"]; /** Half steps up to the note. */ steps: 1 | 2; says: BendSays | null } | null;
  /** The exercises in a row. */
  row: {
    minutes: number;
    lengths: readonly number[];
    items: readonly { id: string; name: string; kind: ExerciseKind; tempo: number; on: boolean; done: boolean }[];
    /** Seconds left of the one that plays, and of all of them. */
    left: number;
    total: number;
    /** All of them were played. */
    done: boolean;
  };
  otherGuitar: boolean;
}

export interface TechniqueCommands {
  start(): Promise<void>;
  pause(): void;
  setPage(page: TechniquePage): void;
  /** Shows an exercise; in a row it goes on with that one. */
  setExercise(id: string): void;
  setFret(fret: FretNumber): void;
  setNames(names: TechniqueState["names"]): void;
  setTempo(bpm: number): void;
  /** It was clean at this tempo: that is kept, and it goes on a little faster. */
  clean(): void;
  /** It was not: it goes on slower. */
  messy(): void;
  setMinutes(minutes: number): void;
  /** Other exercises for the row. */
  swap(): void;
  /** Turns the microphone on to hear a bend. */
  listen(): Promise<void>;
  deaf(): void;
}

export type TechniqueFacade = Facade<TechniqueState, TechniqueCommands> & {
  now(): RiffNow;
  /** How far the string is bent at this moment, in half steps from the note that is fretted; `null` while none is heard. */
  bent(): number | null;
};

/** Everything a screen may touch. */
export interface ScreenSession {
  readonly play: PlayFacade;
  readonly explore: ExploreFacade;
  readonly practice: PracticeFacade;
  readonly library: LibraryFacade;
  readonly shell: ShellFacade;
  readonly tuner: TunerFacade;
  readonly jam: JamFacade;
  readonly licks: LicksFacade;
  readonly technique: TechniqueFacade;
}

/** The session as the app frame holds it. */
export interface Session extends ScreenSession {
  /** Resolves when the saved library and profile have been read (or found to be out of reach). */
  readonly ready: Promise<void>;
  /** Where the last visit ended, kept on this device; `null` on a first visit. */
  readonly left: Place | null;
  /**
   * A bare address (UX-07b): waits for what the last visit left to be read, says what was
   * brought back in the shell's line, and answers with the place to show: the cards on a first visit. Nothing sounds.
   */
  restore(): Promise<Place>;
  /** The app frame shows a screen: leaving Play pauses it and gives the player's own instrument back. */
  enterScreen(place: Place): void;
  /** The screens as the first lessons have them: with a neck and a practice of their own, the rest the same. Made when they are first asked for. */
  lessons(): ScreenSession;
  /** Puts one of the first songs on the page of the lessons. */
  openFirstSong(id: string): Outcome;
  /** Goes from the pages of Practice to the first lessons, or back: what sounds stops, and both know the same history. */
  turnTo(pages: "practice" | "lessons"): void;
  /** The window's size in CSS pixels, for the layout class, and how much larger than 16 px the text is (2 at 200%). */
  setWindowSize(width: number, height: number, textScale?: number, touch?: boolean): void;
  /** Writes what is waiting to be saved now (the page is going away). */
  flush(): Promise<void>;
  /** Stops all sound, timers and workers. */
  dispose(): void;
}
