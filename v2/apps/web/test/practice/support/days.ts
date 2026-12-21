import type { HeatmapCell, HeatmapLevel, IsoDate } from "@gt/contracts";

/** `days` after (or, when negative, before) a date. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10) as IsoDate;
}

const level = (minutes: number): HeatmapLevel => (minutes === 0 ? 0 : minutes < 20 ? 1 : minutes < 40 ? 2 : minutes < 60 ? 3 : 4);

/** Sixteen weeks of days ending on `today`, as the view-model has them. */
export function span(today: IsoDate, minutesOf: (daysAgo: number) => number = () => 0): HeatmapCell[] {
  return Array.from({ length: 112 }, (_, i) => {
    const ago = 111 - i;
    const minutes = minutesOf(ago);
    return { date: addDays(today, -ago), minutes, level: level(minutes) };
  });
}

/** A Monday. */
export const TODAY: IsoDate = "2026-12-21";
