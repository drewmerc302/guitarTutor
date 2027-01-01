/**
 * The exercises of the Technique page, all written for the app, with frets counted from the one the hand starts at. Each
 * goes over all six strings; only the bends stay on the thin ones, which are the ones that are bent. Pure.
 */

import type { Written } from "./riff";
import type { ExerciseKind, RiffFinger } from "./types";

export interface Exercise {
  id: string;
  name: string;
  kind: ExerciseKind;
  /** What to do, and what to listen for. */
  why: string;
  /** The tempo it opens at, and one that is worth reaching. */
  bpm: number;
  goal: number;
  bars: number;
  /** Down and up strokes are over the tab. */
  strokes?: true;
  notes: readonly Written[];
}

const T = 1 / 3;
const DOWN = [1, 2, 3, 4, 5, 6] as const;
const UP = [6, 5, 4, 3, 2, 1] as const;
type Step = readonly [string: number, fret: number, how?: Written[4], finger?: RiffFinger];

/** Notes of the same length, one after the other. */
const run = (each: number, steps: readonly Step[], from = 0): Written[] => steps.map(([string, fret, how, finger]) => [string, fret, how, finger] as const).map(([string, fret, how, finger], i) => [from + i * each, each, string, fret, how, finger]);

/** The upper fret of the minor pentatonic box on each string; the lower one is where the hand is. */
const top = (string: number): number => (string >= 3 && string <= 5 ? 2 : 3);
/** The box from the lowest note to the highest. */
const BOX: readonly Step[] = UP.flatMap((s): Step[] => [[s, 0], [s, top(s)]]);
const SKIPS = [6, 4, 5, 3, 4, 2, 3, 1].flatMap((s): Step[] => [[s, 0], [s, top(s)]]);

export const EXERCISES: readonly Exercise[] = [
  { id: "one-finger-a-fret", name: "One finger a fret", kind: "Warm-up", why: "Four fingers, four frets, every string. Keep each finger down until the next string.", bpm: 70, goal: 110, bars: 3, strokes: true, notes: run(0.5, UP.flatMap((s): Step[] => [[s, 0], [s, 1], [s, 2], [s, 3]])) },
  { id: "out-of-order", name: "Fingers out of order", kind: "Warm-up", why: "First, third, second, fourth. Slow enough that none of them gets lost.", bpm: 60, goal: 100, bars: 3, strokes: true, notes: run(0.5, UP.flatMap((s): Step[] => [[s, 0], [s, 2], [s, 1], [s, 3]])) },
  { id: "down-and-up", name: "Down and up", kind: "Picking", why: "Strict down and up strokes, also where you change string.", bpm: 80, goal: 130, bars: 3, strokes: true, notes: run(0.5, [...BOX, ...BOX.slice(0, -1).reverse(), [6, 0]]) },
  { id: "skip-a-string", name: "Skip a string", kind: "Picking", why: "Jump over a string without touching it.", bpm: 66, goal: 100, bars: 4, strokes: true, notes: run(0.5, [...SKIPS, ...[...SKIPS].reverse()]) },
  { id: "three-in-a-row", name: "Three in a row", kind: "Picking", why: "Three up, then start again one note higher. The first of each three is the loud one.", bpm: 60, goal: 100, bars: 3, strokes: true, notes: [...run(T, Array.from({ length: 10 }, (_, i) => BOX.slice(i, i + 3)).flat()), [10, 1.9, 1, 3, "v"]] },
  { id: "one-stroke-three-notes", name: "One stroke, three notes", kind: "Hammer-ons and pull-offs", why: "Pick once, hammer on, pull off. All three just as loud.", bpm: 60, goal: 90, bars: 3, notes: run(T, [...DOWN, ...UP].flatMap((s): Step[] => [[s, 0], [s, top(s), "h"], [s, 0, "p"]])) },
  { id: "third-then-fourth", name: "Third, then little finger", kind: "Hammer-ons and pull-offs", why: "Pick the first note, hammer the second. Come down hard, right behind the fret.", bpm: 60, goal: 100, bars: 3, notes: run(0.5, UP.flatMap((s): Step[] => [[s, 0], [s, 2, "h"], [s, 0], [s, 3, "h"]])) },
  { id: "pull-down-the-strings", name: "Pull off, string by string", kind: "Hammer-ons and pull-offs", why: "Pull a little sideways, as if the finger picks the string on its way out.", bpm: 60, goal: 100, bars: 3, notes: run(0.5, DOWN.flatMap((s): Step[] => [[s, 3], [s, 0, "p"], [s, 2], [s, 0, "p"]])) },
  { id: "slide-and-back", name: "Slide up and back", kind: "Slides and vibrato", why: "One stroke for both notes. Press all the way, or the sound dies.", bpm: 66, goal: 110, bars: 3, notes: run(1, UP.flatMap((s): Step[] => [[s, 0, undefined, 1], [s, 2, "s", 1]])) },
  { id: "slow-even-vibrato", name: "Slow, even vibrato", kind: "Slides and vibrato", why: "Two waves to a beat, all the same size. Speed comes later.", bpm: 60, goal: 80, bars: 6, notes: UP.map((s, i): Written => [i * 4, 3.8, s, 2, "v", 3]) },
  { id: "bend-to-the-note", name: "Bend to the note", kind: "Bends", why: "Hear the note first, then bend up to it and stop there.", bpm: 60, goal: 76, bars: 2, notes: [[0, 1.5, 3, 3, undefined, 2], [2, 1.9, 3, 2, "b1", 3], [4, 1.5, 3, 4, undefined, 4], [6, 1.9, 3, 2, "b2", 3]] },
  { id: "bend-three-strings", name: "Bends on three strings", kind: "Bends", why: "A whole step on each. The thinner the string, the further it goes.", bpm: 60, goal: 76, bars: 3, notes: [[0, 1.5, 3, 4, undefined, 4], [2, 1.9, 3, 2, "b2", 3], [4, 1.5, 2, 5, undefined, 4], [6, 1.9, 2, 3, "b2", 3], [8, 1.5, 1, 5, undefined, 4], [10, 1.9, 1, 3, "b2", 3]] },
];

export const exerciseById = (id: unknown): Exercise | undefined => EXERCISES.find((e) => e.id === id);

/** What is done in a row, one exercise of each kind: the hands are warm first, and the bends, which are the hardest on the fingers, come last. */
const IN_A_ROW: readonly ExerciseKind[] = ["Warm-up", "Picking", "Hammer-ons and pull-offs", "Slides and vibrato", "Bends"];

/** So many different rows there are, until each exercise has been in one. */
export const ROWS = Math.max(...IN_A_ROW.map((kind) => EXERCISES.filter((e) => e.kind === kind).length));

/** The exercises of a row. */
export const rowOf = (row: number): readonly Exercise[] =>
  IN_A_ROW.flatMap((kind) => {
    const all = EXERCISES.filter((e) => e.kind === kind);
    return all[row % all.length] ?? [];
  });
