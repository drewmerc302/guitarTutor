import type { AccentRule, ClickLevel, ExerciseDirection, ExercisePattern, ExerciseRhythm, IsoDate, Subdivision } from "@gt/contracts";
import { dateWords } from "../../design/dates";
import type { BasicsPage, Topic } from "../../session";

/** What the Practice screen calls things, and the small rules for saying them. */

/** What each page of Practice is called. */
export const TOPIC_NAMES: Readonly<Record<Topic, string>> = {
  scales: "Scales",
  arpeggios: "Arpeggios",
  triads: "Triads",
  chords: "Chords",
  intervals: "Intervals",
  progressions: "Progressions",
  songs: "Songs",
  metronome: "Metronome & Tuner",
  keys: "All 12 keys",
};

/** The pages for who has just begun. */
export const BASICS_NAMES: Readonly<Record<BasicsPage, string>> = {
  "first-chords": "First chords",
  "first-scales": "First scales",
  "how-to-practice": "How to practice",
  "first-songs": "First songs",
};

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
  quarters: "Quarters",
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

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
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

/** "57 min", "1 h 30 min", "12 h". */
export function timeWords(minutes: number): string {
  const n = Math.round(minutes);
  const [hours, rest] = [Math.floor(n / 60), n % 60];
  if (hours === 0) return `${String(n)} min`;
  return `${String(hours)} h${rest === 0 ? "" : ` ${String(rest)} min`}`;
}

/** The day of the week of a date, Monday 0 to Sunday 6. */
export function weekdayRow(date: IsoDate): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** A day of the calendar in words: "Mon 2026-12-21: 25 minutes", or "Mon 2026-12-21: no practice". */
export function dayWords(date: IsoDate, minutes: number): string {
  return `${dateWords(date, true)}: ${minutes > 0 ? minutesWords(minutes) : "no practice"}`;
}

/** One click of the bar in words: "Beat 2, second click: soft". */
export function clickName(index: number, subdivision: number, level: ClickLevel): string {
  const beat = Math.floor(index / subdivision) + 1;
  const within = index % subdivision;
  return `Beat ${String(beat)}${within === 0 ? "" : `, ${ORDINALS[within] ?? String(within + 1)} click`}: ${CLICK_WORDS[level]}`;
}

/** "96 bpm". */
export function bpmWords(bpm: number): string {
  return `${String(Math.round(bpm))} bpm`;
}
