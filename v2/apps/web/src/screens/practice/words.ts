import type { AccentRule, ClickLevel, ExerciseDirection, ExercisePattern, ExerciseRhythm, HeatmapCell, IsoDate, KeyMode, Subdivision } from "@gt/contracts";

/** What the Practice screen calls things, and the small rules for saying them. */

/** The modes of a key are named for their scales; a guitarist says major and minor first. */
export const MODE_WORDS: Readonly<Partial<Record<KeyMode, string>>> = { ionian: "Major (Ionian)", aeolian: "Minor (Aeolian)" };

export const PATTERN_LABELS: Readonly<Record<ExercisePattern, string>> = {
  straight: "Straight",
  "double-pick": "Double pick",
  "groups-of-3": "Groups of 3",
  "groups-of-4": "Groups of 4",
  "groups-of-5": "Groups of 5",
  "groups-of-6": "Groups of 6",
  thirds: "Thirds",
  fourths: "Fourths",
  "diatonic-triads": "Triads up the scale",
  "string-skip": "String skipping",
  "one-per-string": "One note per string",
  spider: "Spider",
};

export const RHYTHM_LABELS: Readonly<Record<ExerciseRhythm, string>> = {
  eighths: "Eighths",
  triplets: "Triplets",
  sixteenths: "Sixteenths",
  quintuplets: "Quintuplets",
  sextuplets: "Sextuplets",
};

export const DIRECTION_LABELS: Readonly<Record<ExerciseDirection, string>> = {
  up: "Up",
  down: "Down",
  "up-down": "Up and down",
};

export const ACCENT_LABELS: Readonly<Record<AccentRule, string>> = {
  beat: "On the beat",
  "group-start": "Start of each group",
  "string-change": "On string changes",
  backbeat: "On 2 and 4",
  "chord-tones": "On chord tones",
  none: "No accents",
};

export const SUBDIVISION_LABELS: Readonly<Record<Subdivision, string>> = {
  1: "Beats only",
  2: "Eighths",
  3: "Triplets",
  4: "Sixteenths",
  5: "Quintuplets",
  6: "Sextuplets",
  8: "32nds",
};

/** What a click is called when it is read out; a tap goes to the next one down the list and round again. */
export const CLICK_WORDS: Readonly<Record<ClickLevel, string>> = {
  accent: "loud",
  normal: "normal",
  soft: "soft",
  silent: "silent",
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"] as const;

/** "3:05": minutes and seconds on a clock face. Anything that is not a time is 0:00. */
export function clockWords(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

/** "1 minute", "25 minutes". */
export function minutesWords(minutes: number): string {
  const n = Math.round(minutes);
  return `${String(n)} minute${n === 1 ? "" : "s"}`;
}

/** "1 day", "3 days". */
export function daysWords(days: number): string {
  return `${String(days)} day${days === 1 ? "" : "s"}`;
}

/** The day of the week of a date, Monday 0 to Sunday 6. */
export function weekdayRow(date: IsoDate): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** "Monday 21 December". */
export function dateWords(date: IsoDate): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()] ?? ""} ${String(d.getUTCDate())} ${MONTHS[d.getUTCMonth()] ?? ""}`;
}

/** A day of the heatmap in words: "Monday 21 December: 25 minutes", or "Monday 21 December: no practice". */
export function dayWords(date: IsoDate, minutes: number): string {
  return `${dateWords(date)}: ${minutes > 0 ? minutesWords(minutes) : "no practice"}`;
}

/** The month of a date by its short name, for the head of a column. */
export function monthWords(date: IsoDate): string {
  return (MONTHS[new Date(`${date}T00:00:00Z`).getUTCMonth()] ?? "").slice(0, 3);
}

/**
 * The heatmap as weeks, Monday first. The days run on from the first to the
 * last; the places in the first and the last week that lie outside them are
 * `null`.
 */
export function heatmapWeeks(cells: readonly HeatmapCell[]): (HeatmapCell | null)[][] {
  const first = cells[0];
  if (first === undefined) return [];
  const padded: (HeatmapCell | null)[] = [...Array<null>(weekdayRow(first.date)).fill(null), ...cells];
  while (padded.length % 7 !== 0) padded.push(null);
  return Array.from({ length: padded.length / 7 }, (_, w) => padded.slice(w * 7, w * 7 + 7));
}

/** One click of the bar in words: "Beat 2, second click: soft". */
export function clickName(index: number, subdivision: number, level: ClickLevel): string {
  const beat = Math.floor(index / subdivision) + 1;
  const within = index % subdivision;
  return `Beat ${String(beat)}${within === 0 ? "" : `, ${ORDINALS[within] ?? String(within + 1)} click`}: ${CLICK_WORDS[level]}`;
}

/** The key that `heatmapMove` answers: a week at a time, a day at a time, or the ends of a week. */
export type HeatmapKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Home" | "End" | "PageUp" | "PageDown";

/** The day a key moves to from the day `at`, `null` where it does not move. Home and End: Monday and Sunday of the week; Page Up and Page Down: four weeks, as far as there are any. */
export function heatmapMove(weeks: readonly (HeatmapCell | null)[][], at: IsoDate, key: HeatmapKey): IsoDate | null {
  const w = weeks.findIndex((week) => week.some((c) => c?.date === at));
  const row = weeks[w]?.findIndex((c) => c?.date === at) ?? -1;
  if (w < 0 || row < 0) return null;
  const cell = (week: number, r: number): HeatmapCell | null => weeks[week]?.[r] ?? null;
  const present = (week: number): number[] => (weeks[week] ?? []).flatMap((c, r) => (c === null ? [] : [r]));
  let found: HeatmapCell | null = null;
  switch (key) {
    case "ArrowLeft":
      found = cell(w - 1, row);
      break;
    case "ArrowRight":
      found = cell(w + 1, row);
      break;
    case "ArrowUp":
      found = cell(w, row - 1);
      break;
    case "ArrowDown":
      found = cell(w, row + 1);
      break;
    case "Home":
      found = cell(w, present(w)[0] ?? row);
      break;
    case "End":
      found = cell(w, present(w).at(-1) ?? row);
      break;
    case "PageUp":
    case "PageDown": {
      const toward = key === "PageUp" ? -1 : 1;
      // Four weeks away, or the last week there is; then back to the nearest week that has this weekday.
      for (let to = Math.min(Math.max(w + 4 * toward, 0), weeks.length - 1); to !== w; to -= toward) {
        found = cell(to, row);
        if (found !== null) break;
      }
      break;
    }
  }
  return found === null || found.date === at ? null : found.date;
}
