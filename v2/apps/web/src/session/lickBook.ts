/**
 * The licks of the Licks page, all written for the app: two bars each, in the minor pentatonic and the notes round it, with
 * frets counted from the root on the sixth string. And where on the neck they can be played. Pure.
 */

import type { Instrument, NoteName } from "@gt/contracts";
import { pc } from "@gt/theory";
import { layOut, type RiffNote, type Written } from "./riff";
import type { JamSpot, LickLevel, LickPlace } from "./types";

export interface Lick {
  id: string;
  name: string;
  level: LickLevel;
  /** What is in it, in one short line. */
  why: string;
  bpm: number;
  notes: readonly Written[];
}

/** How long each of them is. */
export const LICK_BARS = 2;
export const LICK_BEATS = 4 * LICK_BARS;

const T = 1 / 3;
/** So many notes of the same length, one after the other from a beat on. */
const run = (from: number, each: number, notes: readonly (readonly [string: number, fret: number, how?: Written[4]])[]): Written[] => notes.map(([string, fret, how], i) => [from + i * each, each, string, fret, how]);

export const LICKS: readonly Lick[] = [
  // Easy
  { id: "bend-and-fall", name: "Bend and fall", level: "easy", why: "One big bend, then walk down to the root.", bpm: 76, notes: [[0, 1, 3, 2, "b2"], [1, 0.5, 2, 0], [1.5, 0.5, 1, 0], [2, 0.5, 2, 3], [2.5, 0.5, 2, 0], [3, 0.5, 3, 2], [3.5, 0.5, 3, 0, "p"], [4, 3, 4, 2, "v"]] },
  { id: "ask-and-answer", name: "Ask and answer", level: "easy", why: "Climb and hang, leave a gap, then come home.", bpm: 80, notes: [[0, 0.5, 4, 0], [0.5, 0.5, 4, 2], [1, 0.5, 3, 0], [1.5, 2, 3, 2, "v"], [4, 0.5, 3, 2], [4.5, 0.5, 3, 0, "p"], [5, 2.5, 4, 2, "v"]] },
  { id: "low-and-slow", name: "Low and slow", level: "easy", why: "All on the thick strings. Let the low root ring.", bpm: 72, notes: [[0, 1, 6, 0], [1, 0.5, 6, 3], [1.5, 0.5, 5, 0], [2, 1.5, 5, 2, "v"], [4, 0.5, 5, 0], [4.5, 0.5, 6, 3], [5, 2.5, 6, 0, "v"]] },
  { id: "say-it-twice", name: "Say it twice", level: "easy", why: "The same four notes start it both times.", bpm: 80, notes: [[0, 0.5, 3, 2], [0.5, 0.5, 2, 0], [1, 1, 2, 3], [2, 1.5, 2, 0, "v"], [4, 0.5, 3, 2], [4.5, 0.5, 2, 0], [5, 0.5, 3, 2], [5.5, 0.5, 3, 0, "p"], [6, 1.8, 4, 2, "v"]] },
  { id: "slide-into-it", name: "Slide into it", level: "easy", why: "Starts with a slide, then steps down to the root.", bpm: 78, notes: [[0, 1.5, 3, 2, "s"], [1.5, 0.5, 2, 0], [2, 1.5, 1, 0, "v"], [4, 0.5, 2, 3], [4.5, 0.5, 2, 0, "p"], [5, 0.5, 3, 2], [5.5, 0.5, 3, 0, "p"], [6, 1.8, 4, 2, "v"]] },
  { id: "high-and-held", name: "High and held", level: "easy", why: "Few notes, and the high root held long.", bpm: 76, notes: [[0, 0.5, 2, 0], [0.5, 0.5, 2, 3], [1, 2.5, 1, 0, "v"], [4, 0.5, 1, 3], [4.5, 0.5, 1, 0, "p"], [5, 0.5, 2, 3], [5.5, 2.2, 1, 0, "v"]] },
  { id: "walk-up", name: "Walk up from the bottom", level: "easy", why: "From the thickest string up to the root in the middle.", bpm: 78, notes: [[0, 0.5, 6, 0], [0.5, 0.5, 6, 3], [1, 0.5, 5, 0], [1.5, 0.5, 5, 2], [2, 0.5, 4, 0], [2.5, 1.5, 4, 2, "v"], [4.5, 0.5, 4, 0], [5, 0.5, 5, 2], [5.5, 2.2, 4, 2, "v"]] },
  { id: "three-bends", name: "One bend, three times", level: "easy", why: "The same bend each time, just as high.", bpm: 72, notes: [[0, 1, 3, 2, "b2"], [1.5, 1, 3, 2, "b2"], [4, 1, 3, 2, "b2"], [5, 0.5, 3, 2], [5.5, 0.5, 3, 0, "p"], [6, 1.8, 4, 2, "v"]] },
  // Medium
  { id: "through-the-blue-note", name: "Through the blue note", level: "medium", why: "Steps down through the flat fifth.", bpm: 84, notes: [[0, 0.5, 2, 3], [0.5, 0.5, 2, 0, "p"], [1, 0.5, 3, 3], [1.5, 0.5, 3, 2, "p"], [2, 0.5, 3, 0, "p"], [2.5, 0.5, 4, 2], [3, 0.5, 4, 0, "p"], [3.5, 3, 4, 2, "v"]] },
  { id: "the-sweet-third", name: "The sweet third", level: "medium", why: "Minor third into major third. Made for a 7 chord.", bpm: 80, notes: [[0, 0.25, 3, 0], [0.25, 0.75, 3, 1, "h"], [1, 0.5, 2, 0], [1.5, 1, 1, 0], [2.5, 0.5, 2, 3], [3, 0.5, 2, 0, "p"], [3.5, 0.5, 3, 1], [4, 3, 4, 2, "v"]] },
  { id: "up-to-the-next-box", name: "Up to the next box", level: "medium", why: "A slide that takes your hand up the neck.", bpm: 80, notes: [[0, 0.5, 3, 0], [0.5, 0.5, 3, 2, "h"], [1, 1, 3, 4, "s"], [2, 0.5, 2, 3], [2.5, 0.5, 2, 5], [3, 0.5, 1, 3], [3.5, 3, 2, 5, "v"]] },
  { id: "low-road", name: "Low road", level: "medium", why: "The blue note again, down on the thick strings.", bpm: 82, notes: [[0, 0.5, 6, 3], [0.5, 0.5, 5, 0], [1, 0.25, 5, 1], [1.25, 0.75, 5, 2, "h"], [2, 0.5, 5, 0], [2.5, 0.5, 6, 3], [3, 0.9, 6, 0], [4, 0.5, 5, 0], [4.5, 0.5, 5, 2, "h"], [5, 0.5, 4, 0], [5.5, 2.2, 4, 2, "v"]] },
  { id: "two-at-a-time", name: "Two at a time", level: "medium", why: "Two strings under one finger, struck together.", bpm: 84, notes: [[0, 0.5, 1, 0], [0, 0.5, 2, 0], [0.5, 0.5, 1, 3], [0.5, 0.5, 2, 3], [1, 1.5, 1, 0], [1, 1.5, 2, 0], [3, 0.5, 1, 3], [3, 0.5, 2, 3], [3.5, 0.5, 1, 0], [3.5, 0.5, 2, 0], [4, 0.5, 3, 2], [4.5, 0.5, 3, 0, "p"], [5, 2.5, 4, 2, "v"]] },
  { id: "falling-in-threes", name: "Falling in threes", level: "medium", why: "Three notes to a beat, all the way down to the root.", bpm: 76, notes: [...run(0, T, [[1, 3], [1, 0, "p"], [2, 3], [1, 0], [2, 3], [2, 0, "p"], [2, 3], [2, 0, "p"], [3, 2], [2, 0], [3, 2], [3, 0, "p"]]), [4, 3.5, 4, 2, "v"]] },
  { id: "bend-and-let-go", name: "Bend and let go", level: "medium", why: "Up and down again in one stroke. Ends on a question.", bpm: 72, notes: [[0, 2, 3, 2, "r2"], [2, 0.5, 3, 0, "p"], [2.5, 1.3, 4, 2, "v"], [4, 0.5, 4, 2], [4.5, 0.5, 3, 0], [5, 2.7, 3, 2, "b2"]] },
  { id: "skip-and-drop", name: "Skip and drop", level: "medium", why: "Jumps over a string on every other note.", bpm: 78, notes: [...run(0, 0.5, [[1, 0], [3, 2], [2, 3], [3, 0], [2, 0], [4, 2], [3, 2], [4, 0]]), [4, 3.5, 4, 2, "v"]] },
  // Hard
  { id: "fast-pull-offs", name: "Fast pull-offs", level: "hard", why: "A short loop that sounds faster than it is.", bpm: 72, notes: [...run(0, 0.25, [[1, 3], [1, 0, "p"], [2, 3], [1, 3], [1, 0, "p"], [2, 3], [1, 3], [1, 0, "p"]]), [2, 1.5, 2, 3, "b2"], [3.5, 0.5, 2, 0], [4, 0.5, 3, 2], [4.5, 0.5, 3, 0, "p"], [5, 2.5, 4, 2, "v"]] },
  { id: "two-ways-to-the-root", name: "Two ways to the root", level: "hard", why: "Bend up to the root, then play it on the next string.", bpm: 80, notes: [[0, 1, 2, 3, "b2"], [1, 0.5, 1, 0], [1.5, 0.5, 2, 3], [2, 0.5, 2, 0, "p"], [2.5, 0.5, 3, 2], [3, 1, 2, 3, "b2"], [4, 0.5, 1, 0], [4.5, 0.5, 1, 3], [5, 0.5, 1, 0, "p"], [5.5, 0.5, 2, 3], [6, 1.8, 1, 0, "v"]] },
  { id: "all-the-way-down", name: "All the way down", level: "hard", why: "Every string of the box in three beats.", bpm: 66, notes: [...run(0, 0.25, [[1, 3], [1, 0, "p"], [2, 3], [2, 0, "p"], [3, 2], [3, 0, "p"], [4, 2], [4, 0, "p"], [5, 2], [5, 0, "p"], [6, 3], [6, 0, "p"]]), [3, 0.5, 5, 0], [3.5, 0.5, 5, 2, "h"], [4, 3.5, 4, 2, "v"]] },
  { id: "climb-in-threes", name: "Climb in threes", level: "hard", why: "Three up, one back, and a bend at the top.", bpm: 72, notes: [...run(0, T, [[6, 0], [6, 3, "h"], [5, 0], [6, 3], [5, 0], [5, 2, "h"], [5, 0], [5, 2, "h"], [4, 0], [5, 2], [4, 0], [4, 2, "h"], [4, 0], [4, 2, "h"], [3, 0], [4, 2], [3, 0], [3, 2, "h"]]), [6, 1.8, 3, 2, "b2"]] },
  { id: "everything-at-once", name: "Everything at once", level: "hard", why: "A slide, a hammer-on, pull-offs and a bend.", bpm: 72, notes: [[0, 0.5, 3, 2, "s"], [0.5, 0.25, 2, 0], [0.75, 0.25, 2, 3, "h"], [1, 1, 1, 0, "v"], [2, 0.25, 1, 3], [2.25, 0.25, 1, 0, "p"], [2.5, 0.5, 2, 3], [3, 1, 3, 2, "b2"], [4, 0.25, 2, 0], [4.25, 0.25, 3, 3], [4.5, 0.25, 3, 2, "p"], [4.75, 0.25, 3, 0, "p"], [5, 2.5, 4, 2, "v"]] },
  { id: "sweet-and-quick", name: "Sweet and quick", level: "hard", why: "Minor into major again, twice as fast.", bpm: 74, notes: [[0, 0.25, 3, 0], [0.25, 0.25, 3, 1, "h"], [0.5, 0.5, 2, 0], [1, 0.25, 3, 0], [1.25, 0.25, 3, 1, "h"], [1.5, 0.5, 1, 0], [2, 0.25, 1, 3], [2.25, 0.25, 1, 0, "p"], [2.5, 0.25, 2, 3], [2.75, 0.25, 2, 2, "p"], [3, 0.5, 2, 0, "p"], [3.5, 0.5, 3, 1], [4, 3.5, 4, 2, "v"]] },
  { id: "three-against-four", name: "Three against four", level: "hard", why: "A roll of three notes that starts somewhere new each time.", bpm: 70, notes: [...run(0, 0.25, [[2, 0], [2, 3, "h"], [1, 0], [2, 0], [2, 3, "h"], [1, 0], [2, 0], [2, 3, "h"], [1, 0], [2, 0], [2, 3, "h"], [1, 0], [2, 0], [2, 3, "h"], [1, 0], [2, 0]]), [4, 1.5, 2, 3, "b2"], [5.5, 0.5, 2, 0], [6, 1.8, 1, 0, "v"]] },
  { id: "deep-end", name: "Deep end", level: "hard", why: "Fast hammer-ons on the three thick strings.", bpm: 70, notes: [[0, 0.25, 6, 0], [0.25, 0.25, 6, 3, "h"], [0.5, 0.25, 5, 0], [0.75, 0.25, 5, 1, "h"], [1, 0.25, 5, 2, "h"], [1.25, 0.25, 5, 0, "p"], [1.5, 0.5, 6, 3], [2, 0.25, 5, 0], [2.25, 0.25, 5, 2, "h"], [2.5, 0.25, 4, 0], [2.75, 0.25, 4, 2, "h"], [3, 0.5, 4, 0], [3.5, 0.5, 5, 2], [4, 0.25, 5, 2], [4.25, 0.25, 5, 1, "p"], [4.5, 0.25, 5, 0, "p"], [4.75, 0.25, 6, 3], [5, 2.5, 6, 0, "v"]] },
];

/** The names of the levels, easy to hard. */
export const LICK_LEVELS: readonly LickLevel[] = ["easy", "medium", "hard"];

export const lickById = (id: unknown): Lick | undefined => LICKS.find((l) => l.id === id);

/** What a solo opens with: three licks, and the parts between them for the player. */
export const FIRST_SOLO: readonly (string | null)[] = ["bend-and-fall", null, "ask-and-answer", null, "through-the-blue-note", null];

/** The root on the sixth string is not under this fret: there has to be room below it for a slide. */
const LOWEST_ROOT = 3;

/** The fret of a root on the sixth string. */
export function homeFret(guitar: Instrument, tonic: NoteName): number {
  const fret = (((pc(tonic) - (guitar.tuning[5] ?? 0)) % 12) + 12) % 12;
  return fret < LOWEST_ROOT ? fret + 12 : fret;
}

/** Where a lick can be played: as it is written, and with the same notes on other strings, where it does not use them all. */
export function placesFor(lick: Lick): LickPlace[] {
  const strings = lick.notes.map((n) => n[2]);
  return [1, ...(Math.max(...strings) < 6 ? [3 as const] : Math.min(...strings) > 1 ? [4 as const] : [])];
}

/** A lick on a guitar, from a root, in box 1 or with the same pitches a string lower (box 3) or higher (box 4). */
export function lickNotes(guitar: Instrument, lick: Lick, tonic: NoteName, place: LickPlace): RiffNote[] {
  const home = homeFret(guitar, tonic);
  const at = placesFor(lick).includes(place) ? place : 1;
  const way = at === 3 ? 1 : at === 4 ? -1 : 0;
  const tuned = (string: number): number => guitar.tuning[string - 1] ?? 0;
  const moved = (string: number, offset: number): JamSpot => ({ string: string + way, fret: home + offset + tuned(string) - tuned(string + way) });
  const frets = lick.notes.map((n) => moved(n[2], n[3]).fret);
  // Another octave where it would be off the neck, or so far up that it is hard to play.
  const by = way === 0 ? 0 : Math.min(...frets) < 1 ? 12 : Math.min(...frets) > 12 ? -12 : 0;
  return layOut(guitar, lick.notes, (string, offset) => {
    const spot = moved(string, offset);
    return { ...spot, fret: spot.fret + by };
  });
}
