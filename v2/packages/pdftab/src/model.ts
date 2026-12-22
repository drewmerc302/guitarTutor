/**
 * The small tab model every reader fills in: a song is bars of beats of notes. `alphatex.ts` writes it as text the
 * importer reads. Kept apart from the readers so that each reader stays about one kind of PDF.
 */

/** Ticks in a quarter note, the same as the engine's. */
export const PPQ = 960;

/** Ticks of each whole-to-sixty-fourth note. */
export const BASES: Readonly<Record<number, number>> = { 1: 3840, 2: 1920, 4: 960, 8: 480, 16: 240, 32: 120, 64: 60 };

export type Link = "hammer" | "pull" | "slide";

export interface Note {
  /** 1 is the highest pitched string. */
  string: number;
  fret: number;
  tie: boolean;
  dead: boolean;
  ghost: boolean;
  harmonic: boolean;
  slideIn: "below" | "above" | null;
  slideOut: "down" | "up" | null;
  link: Link | null;
  /** Semitones at the peak of a bend. */
  bend: number | null;
  release: boolean;
  vibrato: boolean;
  palmMute: boolean;
  letRing: boolean;
}

export function makeNote(string: number, fret: number, extra: Partial<Note> = {}): Note {
  return {
    string,
    fret,
    tie: false,
    dead: false,
    ghost: false,
    harmonic: false,
    slideIn: null,
    slideOut: null,
    link: null,
    bend: null,
    release: false,
    vibrato: false,
    palmMute: false,
    letRing: false,
    ...extra,
  };
}

export interface Beat {
  /** Where it sits across the page (or the column of a text tab). */
  x: number;
  notes: Note[];
  rest: boolean;
  /** Grace notes before the beat. */
  grace: Note[];
  /** 1, 2, 4, 8, 16, 32 or 64; `null` when only a length in ticks is known. */
  base: number | null;
  dots: number;
  /** 3, 5, 6, 7 ...: how many in the space of the next smaller power of two. */
  tuplet: number | null;
  /** Ticks, when only a length is known. */
  dur: number | null;
  /** Ticks from the start of the bar. */
  onset: number | null;
}

export function makeBeat(x: number, notes: Note[] = [], extra: Partial<Beat> = {}): Beat {
  return { x, notes, rest: false, grace: [], base: null, dots: 0, tuplet: null, dur: null, onset: null, ...extra };
}

export interface Bar {
  beats: Beat[];
  timeSig: [number, number];
  /** The page read a time signature in this bar (rather than carrying the last one on). */
  timeSigRead: boolean;
  /** The beats' lengths added up to the bar. */
  rhythmOk: boolean;
  x0: number;
  x1: number;
  /** The page this bar was read from, 1-based. */
  page: number;
}

export function makeBar(x0: number, x1: number, page = 1): Bar {
  return { beats: [], timeSig: [4, 4], timeSigRead: false, rhythmOk: true, x0, x1, page };
}

export interface Song {
  title: string;
  artist: string;
  /** MIDI notes from string 1 down. */
  tuning: number[];
  tempo: number;
  bars: Bar[];
}

export const STANDARD_TUNING: readonly number[] = [64, 59, 55, 50, 45, 40];

/** 3 in the space of 2, 5 in the space of 4, 6 in 4, 7 in 4, 9 in 8. */
export function tupletRatio(n: number): number {
  let p = 1;
  while (p * 2 < n) p *= 2;
  return p / n;
}

/** The ticks a beat lasts, from its base value, dots and tuplet; `null` when nothing about its length is known. */
export function beatTicks(b: Beat): number | null {
  if (b.base === null) return b.dur;
  let t = (BASES[b.base] ?? 0) * (2 - 0.5 ** b.dots);
  if (b.tuplet !== null) t *= tupletRatio(b.tuplet);
  return Math.round(t);
}

export function barLength(bar: Bar): number {
  return Math.trunc((bar.timeSig[0] * 4 * PPQ) / bar.timeSig[1]);
}
