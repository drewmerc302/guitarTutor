/**
 * Practice log, streaks, heatmap, per-item stats, lap trainer and item
 * weighting (03 section 8). Pure: dates are ISO strings supplied by the
 * caller; no `Date`, no clock.
 */

import type {
  Attempt,
  HeatmapCell,
  HeatmapLevel,
  IsoDate,
  ItemStats,
  ItemStatsMap,
  LapTrainerConfig,
  PracticeLog,
} from "@gt/contracts";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;
const MAX_WEEKS = 520;

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function own<T>(rec: { [k: string]: T }, key: string): T | undefined {
  return Object.hasOwn(rec, key) ? rec[key] : undefined;
}

/**
 * True for a real, canonical (zero-padded) `YYYY-MM-DD` calendar date.
 * @public
 */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return dateFromDayNumber(dayNumber(value as IsoDate)) === value;
}

/**
 * Days since 1970-01-01 for a proleptic Gregorian civil date (integer math).
 * @public
 */
export function dayNumber(date: IsoDate): number {
  const [ys = "0", ms = "1", ds = "1"] = date.split("-");
  const m = Number(ms);
  const d = Number(ds);
  const y = Number(ys) - (m <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * Inverse of {@link dayNumber}.
 * @public
 */
export function dateFromDayNumber(n: number): IsoDate {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}` as IsoDate;
}

const MIN_DAY = dayNumber("0000-01-01" as IsoDate);
const MAX_DAY = dayNumber("9999-12-31" as IsoDate);

/**
 * The local calendar day of an instant. The caller supplies the UTC offset
 * of the user's zone in minutes (positive east of UTC).
 *
 * Hardening: a non-finite `epochMs` gives `"1970-01-01"` (the epoch day); a
 * non-finite offset counts as 0; a result outside years 0000 to 9999 is
 * clamped to `"0000-01-01"` or `"9999-12-31"`, so the output is always a
 * canonical four-digit-year date.
 * @public
 */
export function localDay(epochMs: number, utcOffsetMinutes: number): IsoDate {
  if (!Number.isFinite(epochMs)) return "1970-01-01" as IsoDate;
  const offset = Number.isFinite(utcOffsetMinutes) ? utcOffsetMinutes : 0;
  const localMinutes = Math.floor(epochMs / MS_PER_MINUTE) + offset;
  const day = Math.floor(localMinutes / MINUTES_PER_DAY);
  if (!Number.isFinite(day)) return "1970-01-01" as IsoDate;
  return dateFromDayNumber(Math.min(MAX_DAY, Math.max(MIN_DAY, day)));
}

/**
 * An empty practice log.
 * @public
 */
export function emptyLog(): PracticeLog {
  return { days: {}, focusMinutes: {}, bestStreak: 0 };
}

/**
 * Stats for an item never played.
 * @public
 */
export function emptyItemStats(): ItemStats {
  return { bestBpm: null, lastPlayed: null, laps: 0, attempts: 0, correct: 0, loops: [] };
}

function hasPractice(log: PracticeLog, n: number): boolean {
  return (own(log.days, dateFromDayNumber(n))?.minutes ?? 0) > 0;
}

/** Length of the run of practised days that contains day `n` (0 if `n` is empty). */
function runThrough(log: PracticeLog, n: number): number {
  if (!hasPractice(log, n)) return 0;
  let lo = n;
  while (hasPractice(log, lo - 1)) lo--;
  let hi = n;
  while (hasPractice(log, hi + 1)) hi++;
  return hi - lo + 1;
}

/**
 * Add a practice session; returns a new log. `bestStreak` is raised when the
 * session extends a run longer than the previous best. Invalid input (a
 * `date` that is not a real canonical `YYYY-MM-DD`, or `minutes` that is not
 * a finite number greater than 0) is ignored: the log is returned unchanged.
 * @public
 */
export function addSession(log: PracticeLog, date: IsoDate, minutes: number, focus: string): PracticeLog {
  if (!isIsoDate(date) || !Number.isFinite(minutes) || minutes <= 0) return log;
  const prev = own(log.days, date);
  const day = {
    minutes: (prev?.minutes ?? 0) + minutes,
    byFocus: { ...(prev?.byFocus ?? {}), [focus]: (own(prev?.byFocus ?? {}, focus) ?? 0) + minutes },
  };
  const next: PracticeLog = {
    ...log,
    days: { ...log.days, [date]: day },
    focusMinutes: { ...log.focusMinutes, [focus]: (own(log.focusMinutes, focus) ?? 0) + minutes },
  };
  return { ...next, bestStreak: Math.max(log.bestStreak, runThrough(next, dayNumber(date))) };
}

/**
 * Current streak of consecutive practised days. A streak ending yesterday
 * still counts today; a gap of one full day resets it to 0. An invalid
 * `today` gives 0.
 * @public
 */
export function streak(log: PracticeLog, today: IsoDate): number {
  if (!isIsoDate(today)) return 0;
  const t = dayNumber(today);
  const end = hasPractice(log, t) ? t : t - 1;
  let n = end;
  while (hasPractice(log, n)) n--;
  return end - n;
}

function levelOf(minutes: number): HeatmapLevel {
  if (minutes >= 60) return 4;
  if (minutes >= 40) return 3;
  if (minutes >= 20) return 2;
  if (minutes >= 1) return 1;
  return 0;
}

/**
 * The last `weeks * 7` days ending at `today`, oldest first. An invalid
 * `today` gives an empty array; `weeks` is floored and capped at 520 (ten
 * years), so `Infinity` cannot loop forever; NaN or negative gives an empty
 * array. Window alignment: the window is a plain run of days ending today,
 * not aligned to calendar weeks, so the first column starts on whichever
 * weekday `today - (weeks*7 - 1)` falls on; a calendar-grid renderer must pad
 * the first column itself.
 * @public
 */
export function heatmap(log: PracticeLog, weeks: number, today: IsoDate): HeatmapCell[] {
  if (!isIsoDate(today)) return [];
  const t = dayNumber(today);
  const count = Math.min(MAX_WEEKS, Math.max(0, Math.floor(weeks))) * 7;
  const cells: HeatmapCell[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const date = dateFromDayNumber(t - i);
    const minutes = own(log.days, date)?.minutes ?? 0;
    cells.push({ date, minutes, level: levelOf(minutes) });
  }
  return cells;
}

/**
 * Record one attempt (one lap) on an item; returns a new map. `bestBpm`
 * only rises on a clean attempt with a finite `bpm` (a non-finite `bpm` is
 * ignored for `bestBpm`). `lastPlayed` is the later of the existing value and
 * the attempt's date, so an out-of-order attempt never moves it backwards. An
 * attempt with an invalid `date` is ignored: the map is returned unchanged.
 * @public
 */
export function recordAttempt(
  stats: ItemStatsMap,
  itemId: string,
  attempt: Attempt,
): ItemStatsMap {
  if (!isIsoDate(attempt.date)) return stats;
  const prev = own(stats, itemId) ?? emptyItemStats();
  const bestBpm =
    attempt.clean && Number.isFinite(attempt.bpm) ? Math.max(prev.bestBpm ?? attempt.bpm, attempt.bpm) : prev.bestBpm;
  const lastPlayed = prev.lastPlayed !== null && prev.lastPlayed > attempt.date ? prev.lastPlayed : attempt.date;
  const next: ItemStats = {
    ...prev,
    bestBpm,
    lastPlayed,
    laps: prev.laps + 1,
    attempts: prev.attempts + 1,
    correct: prev.correct + (attempt.clean ? 1 : 0),
  };
  return { ...stats, [itemId]: next };
}

/**
 * Tempo for a 1-based lap: `step` is added every `every` laps from `start`,
 * capped at `max`. A negative `step` counts as 0; the result never drops
 * below `min(start, max)` (so `max < start` gives `max`). Non-finite config
 * values fall back to defaults: `start` 60, `step` 0, `every` 1, `max` 300; a
 * non-finite `lap` counts as 1.
 * @public
 */
export function lapTrainer(cfg: LapTrainerConfig, lap: number): number {
  const start = Number.isFinite(cfg.start) ? cfg.start : 60;
  const step = Number.isFinite(cfg.step) ? Math.max(0, cfg.step) : 0;
  const every = Number.isFinite(cfg.every) ? Math.max(1, cfg.every) : 1;
  const max = Number.isFinite(cfg.max) ? cfg.max : 300;
  const laps = Number.isFinite(lap) ? lap : 1;
  const raises = Math.floor(Math.max(0, laps - 1) / every);
  const tempo = Math.min(max, start + raises * step);
  return Math.max(Math.min(start, max), tempo);
}

/**
 * Quiz weight `1 + 4 * (1 - p)` with `p = (correct + 1) / (attempts + 2)`,
 * clamped to the spec's range 1 to 5 (bad data such as `correct > attempts`
 * or negative counts cannot leave it). Non-finite inputs give the unseen-item
 * weight 3.
 * @public
 */
export function itemWeight(stats: Pick<ItemStats, "attempts" | "correct">): number {
  if (!Number.isFinite(stats.attempts) || !Number.isFinite(stats.correct)) return 3;
  const p = (stats.correct + 1) / (stats.attempts + 2);
  const w = 1 + 4 * (1 - p);
  return Number.isFinite(w) ? Math.min(5, Math.max(1, w)) : 3;
}
