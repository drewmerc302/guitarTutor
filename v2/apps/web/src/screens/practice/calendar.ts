import type { IsoDate } from "@gt/contracts";
import { MONTHS, weekdayRow } from "./words";

/** The minutes of each day that has any. */
type Days = Readonly<Partial<Record<IsoDate, number>>>;

/** A month as it is written in a date: "2026-12". */
export type IsoMonth = `${number}-${number}`;

export const monthOf = (date: IsoDate): IsoMonth => date.slice(0, 7) as IsoMonth;

const dateAt = (time: number): IsoDate => new Date(time).toISOString().slice(0, 10) as IsoDate;
const timeOf = (date: IsoDate): number => Date.parse(`${date}T00:00:00Z`);

/** The day so many days on, or back when `n` is negative. */
export const dayFrom = (date: IsoDate, n: number): IsoDate => dateAt(timeOf(date) + n * 86_400_000);

/** The month so many months on, or back when `n` is negative. */
export function monthFrom(month: IsoMonth, n: number): IsoMonth {
  const [year = 0, m = 1] = month.split("-").map(Number);
  return monthOf(dateAt(Date.UTC(year, m - 1 + n, 1)));
}

/** "December". */
export const monthName = (month: IsoMonth): string => MONTHS[Number(month.slice(5)) - 1] ?? "";

/** The days of a month in weeks that begin on Monday: the places before the first day are `null`. */
export function monthDays(month: IsoMonth): (IsoDate | null)[] {
  const first = `${month}-01` as IsoDate;
  const count = Math.round((timeOf(`${monthFrom(month, 1)}-01` as IsoDate) - timeOf(first)) / 86_400_000);
  return [...Array<null>(weekdayRow(first)).fill(null), ...Array.from({ length: count }, (_, i) => dayFrom(first, i))];
}

/** The Monday of the week a day is in. */
export const weekStart = (date: IsoDate): IsoDate => dayFrom(date, -weekdayRow(date));

export interface Total {
  minutes: number;
  days: number;
}

/** The minutes of the days from one to another, both counted, and on how many of them there was practice. */
export function totalOf(days: Days, from: IsoDate, to: IsoDate): Total {
  const inside = Object.entries(days).filter(([date, minutes]) => date >= from && date <= to && (minutes ?? 0) > 0);
  return { minutes: inside.reduce((sum, [, minutes]) => sum + (minutes ?? 0), 0), days: inside.length };
}

export const totalOfMonth = (days: Days, month: IsoMonth): Total => totalOf(days, `${month}-01` as IsoDate, `${month}-31` as IsoDate);

/** The last day that has any practice. */
export function lastDay(days: Days): IsoDate | null {
  const practiced = Object.entries(days).flatMap(([date, minutes]) => ((minutes ?? 0) > 0 ? [date as IsoDate] : []));
  return practiced.sort().at(-1) ?? null;
}

/** The day a key goes to in the calendar, `null` for a key that does not move: a day or a week at a time, and the ends of the week. */
export function dayByKey(date: IsoDate, key: string): IsoDate | null {
  switch (key) {
    case "ArrowLeft":
      return dayFrom(date, -1);
    case "ArrowRight":
      return dayFrom(date, 1);
    case "ArrowUp":
      return dayFrom(date, -7);
    case "ArrowDown":
      return dayFrom(date, 7);
    case "Home":
      return weekStart(date);
    case "End":
      return dayFrom(weekStart(date), 6);
    default:
      return null;
  }
}

/** The points of the line that shows how a tempo went: the days evenly apart, and at least 40 bpm from the bottom to the top, so that a small change looks small. */
export function tempoPoints(tempos: readonly number[], width: number, height: number): { x: number; y: number }[] {
  const [low, high] = [Math.min(...tempos), Math.max(...tempos)];
  const span = Math.max(40, high - low);
  const bottom = (low + high) / 2 - span / 2;
  return tempos.map((bpm, i) => ({
    x: tempos.length === 1 ? width : (i * width) / (tempos.length - 1),
    y: height - ((bpm - bottom) / span) * height,
  }));
}
