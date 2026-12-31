import type { IsoDate } from "@gt/contracts";
import type { HistoryEntry, PracticeState, TempoLine } from "../../session";
import { dayFrom, monthOf } from "./calendar";

/** The minutes of each day, from the last one back; the month before goes the same way. */
const MINUTES = [57, 16, 17, 65, 37, 30, 38, 23, 29, 17, 0, 14, 16, 8, 0, 21, 0, 0, 28, 40, 31, 51, 25, 0, 0, 0, 92, 27, 25, 25];
/** The days it goes back: all of its month and of the one before, whatever their lengths. */
const DAYS = 62;
/** The days in a row the minutes above end with. */
const STREAK = MINUTES.indexOf(0);

/** What was practiced, the last first: the days since, the tempo of each time, and its minutes on the last day. All the songs are made up. */
const THINGS: readonly { title: string; ago: number; tempos: readonly number[]; minutes?: number }[] = [
  { title: "Fmaj7 chord", ago: 0, tempos: [60, 75, 75, 80, 90, 95], minutes: 8 },
  { title: "Last Train Blues", ago: 0, tempos: [65, 80, 80, 85, 85, 85, 90], minutes: 10 },
  { title: "Row Them Home", ago: 0, tempos: [60, 70, 65, 70, 85, 75, 90], minutes: 9 },
  { title: "Three-chord rock in A", ago: 1, tempos: [75, 85, 75, 95, 95] },
  { title: "Harbor Lights", ago: 1, tempos: [60, 65, 60, 65, 65, 60, 65] },
  { title: "Night Cars", ago: 1, tempos: [60, 85, 65, 85, 95, 85, 100] },
  { title: "A minor pentatonic, box 3", ago: 2, tempos: [60, 70, 65, 70, 85, 80, 95] },
  { title: "C major, C shape", ago: 5, tempos: [60, 70, 70, 80, 85, 95] },
];
const LESSON = 30;

/** What Progress shows of two months of practice that nobody did: the last whole month is on the calendar, with every day of it gone by. */
export function progressExample(now: IsoDate): Pick<PracticeState, "today" | "days" | "history" | "tempos" | "log"> {
  const today = dayFrom(`${monthOf(now)}-01` as IsoDate, -1);
  const days: Partial<Record<IsoDate, number>> = {};
  for (let ago = 0; ago < DAYS; ago++) {
    const minutes = MINUTES[ago % MINUTES.length] ?? 0;
    if (minutes > 0) days[dayFrom(today, -ago)] = minutes;
  }
  const history = THINGS.flatMap(({ title, tempos, minutes }, i): HistoryEntry[] => {
    const bpm = tempos.at(-1) ?? null;
    return minutes === undefined ? [] : [{ id: String(i), date: today, title, minutes, from: bpm, to: bpm, byHand: false, opens: true }];
  });
  history.push({ id: "lesson", date: today, title: "Lesson with a teacher", minutes: LESSON, from: null, to: null, byHand: true, opens: false });
  return {
    today,
    days,
    history,
    tempos: THINGS.map(({ title, ago, tempos }, i): TempoLine => ({ entry: String(i), title, tempos, last: dayFrom(today, -ago), opens: true })),
    log: { todayMinutes: MINUTES[0] ?? 0, streak: STREAK, bestStreak: STREAK, heatmap: [], focus: [], nextNote: "F to C is still slow. Start at 60." },
  };
}
