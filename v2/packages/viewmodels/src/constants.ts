/**
 * Named constants of the view-models. The numbers most likely to change at the
 * first visual review live here, so they are tuned by eye without rewriting
 * builders (02 section 5.2).
 */

/** Width of the open-string column, as a fraction of the neck length. */
export const OPEN_COLUMN_WIDTH = 0.05;

/** With this many frets visible or more, wires are spaced by the equal-temperament rule; fewer are spaced uniformly. */
export const PROPORTIONAL_FROM_FRETS = 12;

/** Across-the-strings bend depiction: string spacings of deflection per semitone. */
export const BEND_ACROSS_PER_SEMITONE = 0.5;

/** Across-the-strings bend depiction: the largest deflection in string spacings. */
export const BEND_ACROSS_MAX = 1.5;

/** Strings 1 to this number deflect toward higher string numbers; the rest deflect toward lower ones. */
export const BEND_FLIP_AFTER_STRING = 3;

/** Along-the-string bend depiction: fret spaces of travel per semitone. */
export const BEND_ALONG_PER_SEMITONE = 1;

/** Multiplier on the engine's nominal vibrato depth (string spacings) to get the drawn amplitude. */
export const VIBRATO_DEPTH_SCALE = 1;

/** Frets with a single inlay dot. */
export const SINGLE_INLAYS: readonly number[] = [3, 5, 7, 9, 15, 17, 19, 21];

/** Frets with a double inlay. */
export const DOUBLE_INLAYS: readonly number[] = [12, 24];

/** Draw order of marker kinds: higher is on top. */
export const Z = {
  dimmed: 0,
  context: 10,
  visiting: 20,
  upcomingLater: 25,
  upcomingNext: 30,
  bendOrigin: 35,
  bendGhost: 36,
  active: 40,
} as const;

/** Rows shown by a chord diagram at least. */
export const MIN_DIAGRAM_ROWS = 4;

/** Columns of the form grid. */
export const FORM_GRID_COLUMNS = 4;

/** Bars at which the form grid appears. */
export const FORM_GRID_MIN_BARS = 12;
export const FORM_GRID_MAX_BARS = 32;

/** Weeks of the practice heatmap. */
export const HEATMAP_WEEKS = 12;
