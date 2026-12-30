/**
 * View-models: render-ready output a renderer draws without knowing music
 * (02 section 8, 03 section 10). All geometry is pixel-free: positions are in
 * a unit box (`x` right, `y` down, both 0 to 1) after orientation and
 * handedness have been applied.
 */

import type { CagedShape, Finger, FretNumber, Instrument, PositionSystem, StringNumber, ToneRole, TriadInversion } from "./fretboard";
import type { BendAmount, BendPhase, FretWindow, MarkerRole, MarkerTier } from "./frame";
import type { ImportFailure, ImportReport } from "./import";
import type { ColorBy, LabelMode } from "./lens";
import type { ExerciseDirection, ExercisePattern, ExerciseRhythm, ClickLevel, StrumStrike } from "./generators";
import type { HeatmapCell, IsoDate } from "./practice";
import type { ScoreFormat, Seconds, Tick } from "./score";
import type { DegreeLabel, ScaleId, Semitones } from "./theory";
import type { EventVia, FretEventId, StrumDirection } from "./timeline";
import type { ClockMode, CountInBars } from "./transport";

// ---------------------------------------------------------------------------
// Geometry and settings
// ---------------------------------------------------------------------------

/**
 * A point in the unit box.
 * @public
 */
export interface Point {
  x: number;
  y: number;
}

/**
 * A line segment in the unit box.
 * @public
 */
export interface Segment {
  from: Point;
  to: Point;
}

/**
 * A rectangle in the unit box.
 * @public
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Neck orientation: `horizontal` runs the neck left to right, `vertical` top
 * to bottom like a chord box, with the nut on top.
 * @public
 */
export type Orientation = "horizontal" | "vertical";

/**
 * Handedness; `left` mirrors the along-neck axis.
 * @public
 */
export type Handedness = "right" | "left";

/**
 * How a bend is depicted: `across` pushes the marker sideways (0.5 string
 * spacings per semitone, clamped at 1.5; the default), `along` glides it one
 * fret space per semitone toward the bridge.
 * @public
 */
export type BendDepiction = "across" | "along";

/**
 * Input to the `NeckVM` builder.
 * @public
 */
export interface NeckInput {
  instrument: Instrument;
  viewport: FretWindow;
  orientation: Orientation;
  handedness: Handedness;
}

/**
 * Settings the `MarkerVM` builder applies to a frame.
 * @public
 */
export interface MarkerSettings {
  depiction: BendDepiction;
  labels: LabelMode;
  colorBy: ColorBy;
  /**
   * String spacings per semitone for the `across` depiction, tuned by eye at
   * Gate H. Absent, non-finite, not above 0 or above the 1.5 clamp means the
   * default, 0.5. The total deflection is still clamped at 1.5 spacings.
   * Ignored by `along`. Added after the Gate E freeze (additive, CR-P2-1).
   */
  acrossPerSemitone?: number;
}

// ---------------------------------------------------------------------------
// Neck, markers, strings
// ---------------------------------------------------------------------------

/**
 * The neck: everything static about the board in view.
 * @public
 */
export interface NeckVM {
  orientation: Orientation;
  handedness: Handedness;
  strings: number;
  frets: FretWindow;
  /** The fret of the neck the capo is on, 0 without one. Frets are counted from it; the dots of the board stay where they are on the neck. */
  capo: FretNumber;
  /** Tapering evenly toward the bridge when 12 or more frets are visible, uniform spacing otherwise. */
  fretWires: { fret: FretNumber; line: Segment }[];
  /** One per string; `string` 1 is the highest-pitched. */
  stringLines: { string: StringNumber; line: Segment }[];
  inlays: { fret: FretNumber; double: boolean; at: Point[] }[];
  fretNumbers: { fret: FretNumber; label: string; at: Point }[];
  /** The nut, or the capo when one is set; `null` when the nut is out of view. */
  nut: { kind: "nut" | "capo"; line: Segment } | null;
  /** Area for open-string markers, `null` when the nut is out of view. */
  openColumn: Rect | null;
}

/**
 * What a marker is.
 * @public
 */
export type MarkerKind = "context" | "visiting" | "active" | "upcoming" | "bend-ghost" | "bend-origin";

/**
 * Marker shape: `diamond` natural harmonic, `cross` dead note, `bracket`
 * ghost note, `ring` upcoming next group or bend origin, `dot` rest-of-bar
 * lookahead.
 * @public
 */
export type MarkerShape = "circle" | "ring" | "diamond" | "cross" | "bracket" | "dot";

/**
 * Colour key; the palette that maps keys to colours is the renderer's.
 * @public
 */
export type MarkerColorKey =
  | `role:${MarkerRole}`
  | `finger:${Finger}`
  | `inversion:${TriadInversion}`
  | `shape:${CagedShape}`;

/**
 * One marker to draw.
 * @public
 */
export interface MarkerVM {
  /** Stable across frames for the same marker (for keyed rendering). */
  key: string;
  kind: MarkerKind;
  string: StringNumber;
  fret: FretNumber;
  /** Resting position: the centre of the fret space. */
  rest: Point;
  /** Displacement in neck units: `along` in fret spaces (positive toward the bridge), `across` in string spacings (positive toward higher string numbers). */
  displacement: { along: number; across: number };
  /** Final drawn position: `rest` plus `displacement`. */
  at: Point;
  /** Context tier, for context and visiting markers. */
  tier?: MarkerTier;
  role: MarkerRole;
  colorKey: MarkerColorKey;
  shape: MarkerShape;
  /** `null` when the marker has no label (a context or dimmed marker whose position is in `FretboardFrame.suppressed`, label collisions, `labels: 'none'`). */
  label: string | null;
  /** `tr` on an active marker whose `ActiveMarker.trill` is set (02 section 11). */
  badge?: "tr";
  /** 0 to 1 duration ring, for active markers. */
  progress?: number;
  /** Spoken description, no decimal numbers, for example "E, string 3, fret 9, fourth of B minor, ring finger". */
  a11yLabel: string;
  /** Higher draws on top: active over upcoming over visiting over context. */
  z: number;
  eventId?: FretEventId;
  /**
   * For an active marker whose `ActiveMarker.linkFrom` is set (via `hammer`,
   * `pull` or `slide`): the resting position of the previous note on this
   * string, so a renderer that reads only view-models can draw the 120 ms
   * link arc of 02 section 5.2 from `from` to `at`. Absent otherwise. Added
   * after the Gate E freeze (additive, CR-P2-2).
   */
  link?: { from: Point; via: Extract<EventVia, "hammer" | "pull" | "slide"> };
}

/**
 * A string as drawn, bent where an active bend or vibrato deflects it.
 * @public
 */
export interface StringVM {
  string: StringNumber;
  line: Segment;
  /** The point the string is pulled to, when deflected. */
  deflection?: Point;
}

// ---------------------------------------------------------------------------
// Tab ribbon
// ---------------------------------------------------------------------------

/**
 * Glyph kinds on the tab ribbon.
 * @public
 */
export type RibbonGlyphKind =
  | "bend"
  | "release"
  | "vibrato"
  | "slur"
  | "slide"
  | "palm-mute"
  | "let-ring"
  | "harmonic"
  | "dead"
  | "ghost"
  | "tap";

/**
 * One glyph on the ribbon. Span glyphs (palm mute, let ring, vibrato, slur,
 * slide) have `x2`.
 * @public
 */
export interface RibbonGlyph {
  kind: RibbonGlyphKind;
  /** Line (string) the glyph sits on, when it belongs to one. */
  string?: StringNumber;
  /** 0 to 1 across the ribbon window. */
  x: number;
  x2?: number;
  /** Text such as `full` or `1/2` on a bend arrow. */
  text?: string;
}

/**
 * One fret number on a ribbon line.
 * @public
 */
export interface RibbonFret {
  string: StringNumber;
  /** Fret as printed, for example `7`, `(7)` for a ghost, `x` for dead. */
  text: string;
  eventId: FretEventId;
}

/**
 * A column of simultaneous fret numbers.
 * @public
 */
export interface RibbonColumn {
  tick: Tick;
  /** 0 to 1 across the ribbon window, proportional to ticks inside the bar. */
  x: number;
  frets: RibbonFret[];
}

/**
 * One unrolled bar on the ribbon.
 * @public
 */
export interface RibbonBar {
  /** Unrolled bar index. */
  index: number;
  sourceBar: number;
  /** Bar number as shown, with the source bar number when they differ. */
  label: string;
  x0: number;
  x1: number;
  columns: RibbonColumn[];
}

/**
 * Input window of the `TabRibbonVM` builder.
 * @public
 */
export interface RibbonWindow {
  startTick: Tick;
  endTick: Tick;
  /** Playhead tick. */
  tick: Tick;
}

/**
 * The tab ribbon under the board.
 * @public
 */
export interface TabRibbonVM {
  /** Number of tab lines (strings), line 1 on top. */
  lines: number;
  bars: RibbonBar[];
  glyphs: RibbonGlyph[];
  /** 0 to 1, monotonic in tick. */
  playheadX: number;
  loop: { x1: number; x2: number } | null;
}

// ---------------------------------------------------------------------------
// Chords, transport, strumming
// ---------------------------------------------------------------------------

/**
 * A chord diagram. Rows count down from `baseFret`.
 * @public
 */
export interface ChordDiagramVM {
  /** Chord name, for example "C" or "G/B". */
  name: string;
  strings: number;
  baseFret: FretNumber;
  /** Fret rows shown. */
  rows: number;
  dots: { string: StringNumber; row: number; role: ToneRole; isRoot: boolean; finger?: Finger }[];
  barres: { row: number; fromString: StringNumber; toString: StringNumber; finger?: Finger }[];
  open: StringNumber[];
  muted: StringNumber[];
  /** 1-based position of this voicing among the alternatives ("n of N"). */
  index: number;
  count: number;
}

/**
 * A chord name with an optional diagram.
 * @public
 */
export interface ChordCardVM {
  name: string;
  diagram?: ChordDiagramVM;
}

/**
 * Current and next chord.
 * @public
 */
export interface NowNextVM {
  now: ChordCardVM | null;
  next: ChordCardVM | null;
  /** Bars until the next chord, may be fractional. */
  barsRemaining: number;
}

/**
 * A transport control that can be enabled or disabled.
 * @public
 */
export type TransportControl =
  | "play"
  | "pause"
  | "step-forward"
  | "step-back"
  | "loop"
  | "speed"
  | "count-in"
  | "clock-metric"
  | "clock-step";

/**
 * Transport bar. `clock-metric` is disabled when timing confidence is below
 * 0.5 (VM-10).
 * @public
 */
export interface TransportVM {
  playing: boolean;
  speed: number;
  /** Effective tempo in bpm at the current position, after speed. */
  tempo: number;
  /**
   * The loop: `fromBar` and `toBar` are 1-based unrolled bars for display
   * (the bar containing A, and the bar containing the last played tick B - 1,
   * so a loop ending exactly on a bar line names the bar before it);
   * `fromTick` and `toTick` are the exact
   * points, which may lie on group boundaries inside a bar (02 section 5.4).
   */
  loop: { fromBar: number; toBar: number; fromTick: Tick; toTick: Tick } | null;
  countIn: CountInBars;
  clockMode: ClockMode;
  /** 1-based. */
  bar: number;
  barCount: number;
  enabled: Record<TransportControl, boolean>;
}

/**
 * Mute kind shown on a strum slot.
 * @public
 */
export type SlotMute = "none" | "chuck" | "palm";

/**
 * One slot of the strum grid.
 * @public
 */
export interface StrumSlotVM {
  index: number;
  dir: StrumDirection;
  /** False for an air swing. */
  contact: boolean;
  accent: boolean;
  mute: SlotMute;
  strike: StrumStrike;
  /** For example `1`, `+`, `e`, `a`. */
  countLabel: string;
}

/**
 * Strumming grid.
 * @public
 */
export interface StrumGridVM {
  slotsPerBeat: 2 | 3 | 4;
  slots: StrumSlotVM[];
  /** Current slot index, `null` when stopped. */
  current: number | null;
}

// ---------------------------------------------------------------------------
// Screen view-models named in 02 section 8's last row (minimal shapes)
// ---------------------------------------------------------------------------

/**
 * Metronome display.
 * @beta
 */
export interface MetronomeVM {
  bpm: number;
  beatsPerBar: number;
  subdivision: number;
  levels: ClickLevel[];
  /** 1-based current beat, `null` when stopped. */
  currentBeat: number | null;
  /** True during a silent bar. */
  silent: boolean;
  trainer: { target: number; nextChangeBar: number } | null;
}

/**
 * Exercise summary.
 * @beta
 */
export interface ExerciseVM {
  title: string;
  pattern: ExercisePattern;
  rhythm: ExerciseRhythm;
  direction: ExerciseDirection;
  bpm: number;
  noteCount: number;
  bars: number;
}

/**
 * Practice log summary.
 * @beta
 */
export interface PracticeLogVM {
  todayMinutes: number;
  streak: number;
  bestStreak: number;
  heatmap: HeatmapCell[];
  focus: { focus: string; minutes: number }[];
  nextNote: string | null;
}

/**
 * One library entry as listed.
 * @beta
 */
export interface LibraryItemVM {
  id: string;
  title: string;
  artist: string | null;
  format: ScoreFormat;
  bestBpm: number | null;
  lastPlayed: IsoDate | null;
}

/**
 * The library list.
 * @beta
 */
export interface LibraryVM {
  items: LibraryItemVM[];
}

/**
 * Import flow state.
 * @beta
 */
export interface ImportVM {
  status: "idle" | "reading" | "done" | "failed";
  report: ImportReport | null;
  failure: ImportFailure | null;
  message: string | null;
  tracks: { id: string; label: string; isDefault: boolean; selected: boolean }[];
}

/**
 * Progression builder.
 * @beta
 */
export interface ProgressionVM {
  keyLabel: string;
  chords: { name: string; numeral: string; beats: number; current: boolean }[];
}

/**
 * Context bar: key, tuning and capo in force, and where they came from.
 * @beta
 */
export interface ContextVM {
  keyLabel: string;
  tuningLabel: string;
  capo: number;
  /** `track` when Play has adopted the imported track's instrument. */
  instrumentSource: "user" | "track";
}

/**
 * Lens picker.
 * @beta
 */
export interface LensPickerVM {
  keyLabel: string;
  scale: ScaleId | null;
  chordName: string | null;
  positionLabel: string | null;
  scales: { id: ScaleId; name: string }[];
  positions: { id: string; label: string }[];
}

/**
 * A scale position summary for pickers and outlines.
 * @beta
 */
export interface PositionVM {
  system: PositionSystem;
  id: string;
  label: string;
  loFret: FretNumber;
  hiFret: FretNumber;
  /** Outline polygons in the unit box. */
  outline: Point[][];
}

/**
 * Detail panel for the current lens.
 * @beta
 */
export interface LensDetailVM {
  title: string;
  degrees: DegreeLabel[];
  notes: string[];
  characteristic: DegreeLabel[];
  mood: string | null;
  fitsChords: string[];
}

/**
 * Bend gauge: shows the true bend amount even when the marker's deflection
 * is clamped.
 * @beta
 */
export interface BendGaugeVM {
  eventId: FretEventId;
  amount: BendAmount;
  target: Semitones;
  current: Semitones;
  phase: BendPhase;
  /** For example "full" or "1 1/2". */
  label: string;
}

/**
 * Now-playing header. `formGrid` is present when a piece has 12 to 32 bars
 * and a chord track.
 * @beta
 */
export interface NowPlayingVM {
  title: string;
  artist: string | null;
  section: string | null;
  /** 1-based. */
  bar: number;
  barCount: number;
  seconds: Seconds;
  formGrid: { columns: number; cells: { bar: number; chordName: string; current: boolean }[] } | null;
}
