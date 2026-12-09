/**
 * Practice log and mastery (03 section 8). Engine purity: no `Date` objects;
 * local calendar days are ISO strings supplied by the caller.
 */

import type { LoopRange } from "./transport";

/**
 * A local calendar date as an ISO `YYYY-MM-DD` string. The caller converts
 * from its clock in the user's time zone; the engine never reads a clock.
 * @public
 */
export type IsoDate = `${number}-${number}-${number}`;

/**
 * Practice on one local day.
 * @public
 */
export interface PracticeDay {
  minutes: number;
  /** Minutes per focus (a free-form focus name or item id). */
  byFocus: { [focus: string]: number };
}

/**
 * The practice log.
 * @public
 */
export interface PracticeLog {
  days: { [date: IsoDate]: PracticeDay };
  /** Total minutes per focus across all days. */
  focusMinutes: { [focus: string]: number };
  /** A note to self for the next session. */
  nextNote?: string;
  bestStreak: number;
}

/**
 * Progress on one practice item (a song, exercise or pattern).
 * @public
 */
export interface ItemStats {
  /** Best clean tempo; only increases on a clean attempt. `null` before the first clean attempt. */
  bestBpm: number | null;
  lastPlayed: IsoDate | null;
  /** Laps played. */
  laps: number;
  attempts: number;
  /** Clean attempts. */
  correct: number;
  /** Loops the user has used on this item. */
  loops: LoopRange[];
}

/**
 * Item stats keyed by item id.
 * @public
 */
export type ItemStatsMap = { [itemId: string]: ItemStats };

/**
 * One attempt, the input to `recordAttempt`.
 * @public
 */
export interface Attempt {
  bpm: number;
  clean: boolean;
  /** Local day of the attempt, for `lastPlayed`. */
  date: IsoDate;
}

/**
 * Heatmap level by minutes in a day: 0 none, 1 for 1 to 19, 2 for 20 to 39,
 * 3 for 40 to 59, 4 for 60 or more.
 * @public
 */
export type HeatmapLevel = 0 | 1 | 2 | 3 | 4;

/**
 * One day of the heatmap.
 * @public
 */
export interface HeatmapCell {
  date: IsoDate;
  minutes: number;
  level: HeatmapLevel;
}

/**
 * Lap trainer: raise the tempo by `step` every `every` laps from `start` up
 * to `max`.
 * @public
 */
export interface LapTrainerConfig {
  start: number;
  step: number;
  every: number;
  max: number;
}
