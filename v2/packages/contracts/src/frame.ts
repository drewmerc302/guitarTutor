/**
 * The live fretboard contract: `frameAt` output and camera (02 section 5,
 * 03 section 6.2).
 */

import type { CagedShape, Finger, FretNumber, Fretted, StringNumber, TriadInversion } from "./fretboard";
import type { Seconds, Tick } from "./score";
import type { ChordSymbol, DegreeLabel, Semitones } from "./theory";
import type { EventFlags, EventVia, FretEventId } from "./timeline";
import type { LoopRange } from "./transport";

/**
 * Musical role of a context marker. `outside` marks a chord tone that is not
 * in the overlaid scale, so the clash is visible.
 * @public
 */
export type MarkerRole = "root" | "chordTone" | "scaleTone" | "outside";

/**
 * Context tier: `dimmed` is the pattern just left, shown for one bar after a
 * position change.
 * @public
 */
export type MarkerTier = "current" | "dimmed";

/**
 * Which lens of an intersection view a marker belongs to.
 * @public
 */
export type OverlayMembership = "a" | "b" | "both";

/**
 * A static marker of the lens's pattern (or a visiting note). It carries no
 * per-tick state: whether it is suppressed right now is in
 * {@link FretboardFrame.suppressed}, so the resolved objects can be shared
 * across frames unchanged.
 * @public
 */
export interface ContextMarker {
  string: StringNumber;
  fret: FretNumber;
  role: MarkerRole;
  tier: MarkerTier;
  labels: {
    degree: DegreeLabel;
    /** Note name spelled by the key, for example "F#". */
    note: string;
    /** Degree relative to the lens chord, when there is one. */
    chordDegree?: DegreeLabel;
  };
  inOverlay?: OverlayMembership;
  /** Finger from the position or arpeggio shape, for `labels: 'finger'` and `colorBy: 'finger'`. */
  finger?: Finger;
  /** CAGED shape the note belongs to, for `colorBy: 'shape'`. */
  shape?: CagedShape;
  /** Triad inversion the note belongs to, for `colorBy: 'inversion'`. */
  inversion?: TriadInversion;
}

/**
 * Phase of a bend at the frame's tick.
 * @public
 */
export type BendPhase = "pre" | "rising" | "held" | "falling";

/**
 * A bend's size named the way guitarists say it: 0.5 semitones `1/4`, 1.0
 * `1/2`, 2.0 `full`, 3.0 `1 1/2`, 4.0 `2`, anything else `other` (FR-17).
 * @public
 */
export type BendAmount = "1/4" | "1/2" | "full" | "1 1/2" | "2" | "other";

/**
 * The ghost marker at a bend's target fret on the same string.
 * @public
 */
export interface BendGhost extends Fretted {
  /** Degree of the target pitch. */
  label: DegreeLabel;
}

/**
 * Bend state of an active marker.
 * @public
 */
export interface ActiveBend {
  phase: BendPhase;
  /** Peak of the curve in semitones. */
  target: Semitones;
  ghost: BendGhost;
  amount: BendAmount;
  /**
   * Upper limit on sideways deflection in string spacings, present when a
   * sounding marker occupies the neighbouring string within one fret (unison
   * bend, FR-16: 0.5).
   */
  deflectionCap?: number;
}

/**
 * A note sounding now.
 * @public
 */
export interface ActiveMarker {
  eventId: FretEventId;
  /** The fretted origin. */
  string: StringNumber;
  fret: FretNumber;
  finger?: Finger;
  via: EventVia;
  /** 0 to 1 through the event; a renderer draws it as a duration ring. */
  progress: number;
  /** Semitones right now from the bend curve; vibrato is reported separately. */
  pitchOffset: Semitones;
  bend?: ActiveBend;
  /**
   * Vibrato state. The cycle rate is an engine constant (02 section 5.2:
   * 5.5 or 6.5 Hz), not a `FrameOptions` field; FR-7's "configured rate"
   * means that constant.
   */
  vibrato?: {
    /** 0 to 1 within the current cycle; 0 before the vibrato's start tick. */
    phase: number;
    /** Nominal deflection in string spacings (0.2 slight, 0.35 wide); viewmodels own the final constant. */
    depth: number;
  };
  slide?: { fromFret: FretNumber; toFret: FretNumber; t: number };
  /**
   * Origin of the link arc for `via` `hammer`, `pull` and `slide`: the
   * previous event's position on this string, which is no longer active, so
   * the renderer can draw the 120 ms arc from it (02 section 5.2). Absent for
   * other `via` values.
   */
  linkFrom?: Fretted;
  /**
   * True for a trill or tremolo picked faster than 8 strikes a second: the
   * marker stays lit with a "tr" badge instead of flickering (02 section 11).
   */
  trill?: boolean;
  labels: {
    degree: DegreeLabel;
    note: string;
    /** Degree of the current pitch, switching at the half-way point between semitones. */
    sounding: DegreeLabel;
  };
  flags: EventFlags;
}

/**
 * A note coming up, shown when lookahead is on.
 * @public
 */
export interface UpcomingMarker {
  eventId: FretEventId;
  string: StringNumber;
  fret: FretNumber;
  finger?: Finger;
  /** Ticks until the note starts. */
  leadTicks: Tick;
  /** True for the next group (hollow ring); false for later groups of the bar (small grey dot). */
  next: boolean;
  labels: { degree: DegreeLabel; note: string };
}

/**
 * A fret window shown by the camera.
 * @public
 */
export interface FretWindow {
  loFret: FretNumber;
  hiFret: FretNumber;
}

/**
 * Everything the neck must draw at one tick.
 *
 * Deviation from the 02 section 5.1 sketch (Gate C): the sketch keeps dimmed
 * markers inside `context` and a `suppressed` flag on each `ContextMarker`.
 * Both change during a segment, so either `context` would get a new array
 * (breaking FR-10, stable identity within a segment) or shared marker objects
 * would be mutated (breaking FR-9, purity). To satisfy FR-9 and FR-10
 * together, the previous segment's markers live in `dimmed` and the
 * suppressed positions live in `suppressed`; `context` holds only the
 * current segment's resolved markers.
 * @public
 */
export interface FretboardFrame {
  tick: Tick;
  seconds: Seconds;
  /** Index into the lens track; context changes only when this changes. */
  segment: number;
  title: string;
  /**
   * The current segment's resolved markers only, all with tier `current`.
   * The same array identity (and the same marker objects) for every tick of
   * the segment (FR-10).
   */
  context: ContextMarker[];
  /**
   * The previous segment's markers with tier `dimmed`, for one bar after a
   * segment change (03 section 6.2 step 1); empty otherwise. Viewmodels draw
   * them below `context`.
   */
  dimmed: ContextMarker[];
  /**
   * Positions of context, dimmed or visiting markers covered right now by an
   * active marker's travel (bend deflection or slide path, FR-4); empty when
   * none. A marker whose position is listed here yields no label (VM-9).
   */
  suppressed: Fretted[];
  /** Out-of-pattern notes near their use. */
  visiting: ContextMarker[];
  /** Sounding now. */
  active: ActiveMarker[];
  /** Next group, or the rest of the bar, if lookahead is on. */
  upcoming: UpcomingMarker[];
  bar: {
    /** Unrolled bar index, 0-based. */
    index: number;
    /**
     * 1-based fractional beat within the bar (1.0 is the downbeat). During the
     * count-in (negative ticks) index and beat count back from bar 0 and beat may
     * be negative, matching the transport's count-in convention (TR-4).
     */
    beat: number;
    chord?: ChordSymbol;
  };
  /**
   * The `follow` window that continuous playback from tick 0 would show at this
   * tick (rate limits and bend holds applied along that path). A renderer that
   * seeks, loops or uses another policy threads its own state through
   * `viewportFor` instead.
   */
  camera: FretWindow;
}

/**
 * Lookahead setting: `off` reproduces the reference video, `next` shows the
 * next group, `bar` shows the rest of the bar.
 * @public
 */
export type Lookahead = "off" | "next" | "bar";

/**
 * Options for `frameAt`.
 * @public
 */
export interface FrameOptions {
  lookahead: Lookahead;
  /** With a loop set, the first group at A is upcoming during the last group before B. */
  loop?: LoopRange;
}

/**
 * Resolved context markers per lens segment (`resolveLens` of each segment's
 * lens), computed once so `context` keeps its array identity.
 * @public
 */
export type ResolvedLensTrack = ContextMarker[][];

/**
 * Camera policy: `follow` tracks the hand; `full` shows the whole neck and
 * never scrolls.
 * @public
 */
export type CameraPolicy = "follow" | "full";

/**
 * A camera viewport with the tick it takes effect at. The follow camera is
 * planned from the notes ahead (`viewportFor`), so this is a tick of the plan.
 * @public
 */
export interface Viewport extends FretWindow {
  sinceTick: Tick;
}
