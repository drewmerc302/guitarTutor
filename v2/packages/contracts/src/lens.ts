/**
 * Lens and lens track (02 section 4.5, 03 section 6.1). A lens decides what
 * theory is drawn on the neck.
 */

import type { FretNumber } from "./fretboard";
import type { Tick } from "./score";
import type { ChordSymbol, Key, ScaleId } from "./theory";

/**
 * Position systems a lens can filter to; `window` is a plain fret range.
 * @public
 */
export type LensPositionSystem = "caged" | "3nps" | "box" | "diagonal" | "blues" | "window";

/**
 * The position filter of a lens.
 * @public
 */
export interface LensPosition {
  system: LensPositionSystem;
  /** Position id for every system but `window` (see `Position.id`). */
  id?: string;
  /** Fret range for `window`. */
  loFret?: FretNumber;
  hiFret?: FretNumber;
  /**
   * Octave shift of a `caged`, `3nps` or `box` position, in octaves (12
   * frets each): `1` draws the pattern 12 frets higher. Absent means 0.
   * `autoLens` sets it when a span lies in a shifted copy of a pattern.
   */
  octave?: number;
}

/**
 * What marker labels show.
 * @public
 */
export type LabelMode = "degree" | "note" | "finger" | "none";

/**
 * What marker colours encode.
 * @public
 */
export type ColorBy = "role" | "finger" | "inversion" | "shape";

/**
 * What degree labels are relative to.
 * @public
 */
export type DegreesRelativeTo = "key" | "chord";

/**
 * A lens without an overlay. The overlay of a {@link Lens} is a `LensBase`,
 * which caps overlays at one (02 section 11: three lenses are not allowed).
 * @public
 */
export interface LensBase {
  key: Key;
  /** Absent: the key's own scale. */
  scale?: ScaleId;
  chord?: ChordSymbol;
  position?: LensPosition;
  degreesRelativeTo: DegreesRelativeTo;
  labels: LabelMode;
  colorBy: ColorBy;
  /** Show every other scale note faintly. */
  ghosts: boolean;
  /** Degrees (semitones above the reference) removed from the result. */
  hiddenDegrees?: number[];
}

/**
 * A lens: what theory is drawn on the neck, with at most one overlay
 * (Explore's intersection view).
 * @public
 */
export interface Lens extends LensBase {
  overlay?: LensBase;
}

/**
 * One lens over a span of ticks.
 * @public
 */
export interface LensSegment {
  startTick: Tick;
  endTick: Tick;
  lens: Lens;
  /** For example "B minor pentatonic, box 1 (E shape)". */
  title: string;
  /** True when the user pinned this lens. */
  pinned: boolean;
}

/**
 * Lens segments in tick order. In Explore it is one segment covering nothing
 * in time.
 * @public
 */
export type LensTrack = LensSegment[];

/**
 * Failure codes of `resolveLens`.
 * @public
 */
export type LensFailure = "unknown-position" | "unsupported-system";
