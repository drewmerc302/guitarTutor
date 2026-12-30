/**
 * What Practice keeps on the device beside the profile (UX-04a): each drill's own tempo and choices, so that "Pick up
 * again" brings them back, and the entries the app writes into the history by itself. Both are read back with a look:
 * what a device keeps is never believed without one.
 */

import type { IsoDate, PracticeLog, SpeedTrainer } from "@gt/contracts";
import { dayNumber, isIsoDate, streak } from "@gt/practice";
import type { DrillKind } from "../types";

/** Drills remembered, the least recent forgotten first. */
export const MAX_REMEMBERED = 24;
/** Entries kept in the history. */
export const MAX_ENTRIES = 2000;
/** The longest title or focus that is kept. */
const MAX_TEXT = 200;

const KINDS: readonly DrillKind[] = ["scale", "strumming", "keys", "click"];

/** A drill as it was left: what it is called, the tempo it was set to and the one it reached, and its choices (the screen of each kind reads its own `data`). */
export interface RememberedDrill {
  id: string;
  kind: DrillKind;
  title: string;
  tempo: number;
  /** The tempo it stopped at when the speed trainer moved it; `null` when it did not move. */
  reached: number | null;
  /** Counts up with each time the drill is used: the biggest is the most recent. */
  at: number;
  /** True once it has been played: only those are offered again. */
  started: boolean;
  trainer: SpeedTrainer | null;
  data: unknown;
  /** The saved item it was opened from or saved as, by id: it goes by the name of that one, and goes with it. */
  saved: string | null;
}

/** One entry of the history as it is kept. `drill` is the drill it was practiced in, `null` for a session by hand. */
export interface LoggedEntry {
  id: string;
  drill: string | null;
  date: IsoDate;
  title: string;
  /** What the minutes were counted under in the log's focus split. */
  focus: string;
  minutes: number;
  from: number | null;
  to: number | null;
  byHand: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" && value.length <= MAX_TEXT ? value : undefined);
const bpm = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value >= 20 && value <= 400 ? Math.round(value) : undefined);

export function readTrainer(value: unknown): SpeedTrainer | null {
  if (!isObject(value)) return null;
  const { step, everyBars, target } = value;
  if (typeof step !== "number" || typeof everyBars !== "number" || typeof target !== "number") return null;
  if (![step, everyBars, target].every(Number.isFinite) || step < 1 || everyBars < 1) return null;
  return { step: Math.min(20, Math.round(step)), everyBars: Math.min(400, Math.round(everyBars)), target: Math.min(400, Math.max(20, Math.round(target))) };
}

/** The drills a device kept, and which was on the page; anything that cannot be read is left out. */
export function readDrills(raw: unknown): { current: string | null; drills: RememberedDrill[] } {
  if (!isObject(raw) || !Array.isArray(raw.drills)) return { current: null, drills: [] };
  const drills: RememberedDrill[] = [];
  for (const item of raw.drills as unknown[]) {
    if (!isObject(item)) continue;
    const id = text(item.id);
    const title = text(item.title);
    const tempo = bpm(item.tempo);
    const kind = KINDS.find((k) => k === item.kind);
    if (id === undefined || title === undefined || tempo === undefined || kind === undefined || drills.some((d) => d.id === id)) continue;
    drills.push({
      id,
      kind,
      title,
      tempo,
      reached: bpm(item.reached) ?? null,
      at: typeof item.at === "number" && Number.isFinite(item.at) ? item.at : 0,
      started: item.started === true,
      trainer: readTrainer(item.trainer),
      data: item.data,
      saved: text(item.saved) ?? null,
    });
  }
  const current = text(raw.current);
  return { current: current !== undefined && drills.some((d) => d.id === current) ? current : null, drills: drills.slice(0, MAX_REMEMBERED) };
}

/** The entries a device kept, oldest first; anything that cannot be read is left out. */
export function readEntries(raw: unknown): LoggedEntry[] {
  if (!isObject(raw) || !Array.isArray(raw.entries)) return [];
  const entries: LoggedEntry[] = [];
  for (const item of raw.entries as unknown[]) {
    if (!isObject(item)) continue;
    const id = text(item.id);
    const title = text(item.title);
    const focus = text(item.focus);
    const { date, minutes } = item;
    if (id === undefined || title === undefined || focus === undefined || typeof date !== "string" || !isIsoDate(date)) continue;
    if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60 || entries.some((e) => e.id === id)) continue;
    entries.push({
      id,
      drill: text(item.drill) ?? null,
      date,
      title,
      focus,
      minutes,
      from: bpm(item.from) ?? null,
      to: bpm(item.to) ?? null,
      byHand: item.byHand === true,
    });
  }
  return entries.slice(-MAX_ENTRIES);
}

/** The longest run of days in a row in a log. */
export function longestStreak(log: PracticeLog): number {
  const days = Object.keys(log.days).filter(isIsoDate).map(dayNumber).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  days.forEach((d, i) => {
    run = i > 0 && d === (days[i - 1] ?? 0) + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/**
 * The log without some minutes of one focus on one day: what taking one entry out of the history does. A day left with
 * no minutes is no day of practice at all, and the best streak goes down only when that day had set it.
 */
export function withoutMinutes(log: PracticeLog, date: IsoDate, minutes: number, focus: string): PracticeLog {
  const day = own(log.days, date);
  if (day === undefined) return log;
  const left = day.minutes - minutes;
  const inFocus = (own(day.byFocus, focus) ?? 0) - minutes;
  const byFocus = Object.fromEntries(Object.entries(day.byFocus).filter(([name]) => name !== focus));
  if (inFocus > 1e-9) byFocus[focus] = inFocus;
  const gone = left <= 1e-9;
  const days = gone
    ? (Object.fromEntries(Object.entries(log.days).filter(([d]) => d !== date)) as PracticeLog["days"])
    : { ...log.days, [date]: { minutes: left, byFocus } };
  const totalLeft = (own(log.focusMinutes, focus) ?? 0) - minutes;
  const focusMinutes = Object.fromEntries(Object.entries(log.focusMinutes).filter(([name]) => name !== focus));
  if (totalLeft > 1e-9) focusMinutes[focus] = totalLeft;
  const next = { ...log, days, focusMinutes };
  return gone && streak(log, date) === log.bestStreak ? { ...next, bestStreak: longestStreak(next) } : next;
}
