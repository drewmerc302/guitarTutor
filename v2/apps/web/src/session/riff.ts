/**
 * A short piece of music for one guitar, as the Licks and the Technique page have it: how it is written down, where it is
 * on the neck, and what the neck, the tab and the band make of it. Pure.
 */

import type { Handedness, Instrument, RibbonBar, RibbonGlyph, TabRibbonVM } from "@gt/contracts";
import { bendAmountText, neckVM } from "@gt/viewmodels";
import type { BandNote } from "../audio";
import { instrumentOf } from "./core";
import { BEATS_TO_A_BAR } from "./jamBallad";
import type { JamSpot, RiffFinger, RiffMark, RiffNeck } from "./types";

/**
 * How a note begins or what is done to it. `h` is hammered on, `p` pulled off and `s` slid into, each from the note before
 * it on the string (`s` from two frets below where there is none); `b1` is bent up a half step, `b2` a whole one, and `r2`
 * is let down again; `v` shakes.
 */
export type How = "h" | "p" | "s" | "b1" | "b2" | "r2" | "v";

/** A note as it is written: where in the piece and how long, in beats, its string, its fret counted from a home fret, and the finger where it is not the usual one. */
export type Written = readonly [at: number, beats: number, string: number, fret: number, how?: How, finger?: RiffFinger];

/** A note on the neck. */
export interface RiffNote extends JamSpot {
  at: number;
  beats: number;
  midi: number;
  how: How | null;
  finger: RiffFinger;
  /** The fret it is hammered, pulled or slid from. */
  from: number | null;
}

/** The open strings of a guitar, the thinnest first. */
const STANDARD = [64, 59, 55, 50, 45, 40];
/** The neck goes to this fret, and further where the music does. */
const LEAST_FRETS = 15;
const TICKS = 960;
const LAST_FRET = 24;

/** The guitar that the shapes fit: the player's own where its strings are as far apart as usual, whatever they are tuned to, and a usual one otherwise. */
export function guitarFor(own: Instrument): { guitar: Instrument; own: boolean } {
  const fits = own.tuning.length === STANDARD.length && own.tuning.every((midi, i) => midi - (own.tuning[0] ?? 0) === (STANDARD[i] ?? 0) - (STANDARD[0] ?? 0));
  const guitar = fits ? instrumentOf(own.tuning, 0) : undefined;
  const usual = guitar ?? instrumentOf(STANDARD, 0);
  if (usual === undefined) throw new Error("riff: there is no usual guitar");
  return { guitar: usual, own: guitar !== undefined };
}

/** The notes of a piece on a guitar; `place` says where a written string and fret are. */
export function layOut(guitar: Instrument, written: readonly Written[], place: (string: number, fret: number) => JamSpot): RiffNote[] {
  const last = new Map<number, number>();
  return written.map(([at, beats, string, offset, how = null, finger]) => {
    const spot = place(string, offset);
    const before = last.get(spot.string);
    last.set(spot.string, spot.fret);
    const linked = how === "h" || how === "p" || how === "s";
    return {
      ...spot,
      at,
      beats,
      midi: (guitar.tuning[spot.string - 1] ?? 0) + spot.fret,
      how,
      finger: finger ?? (Math.min(4, Math.max(1, offset + 1)) as RiffFinger),
      from: linked ? (before ?? (how === "s" ? Math.max(0, spot.fret - 2) : null)) : null,
    };
  });
}

/** The lowest and the highest fret of some notes. */
export const fretsOf = (notes: readonly JamSpot[]): { from: number; to: number } => ({ from: Math.min(...notes.map((n) => n.fret)), to: Math.max(...notes.map((n) => n.fret)) });

/** How far a note is bent, in half steps. */
export const bendOf = (how: How | null): 0 | 1 | 2 => (how === "b1" ? 1 : how === "b2" || how === "r2" ? 2 : 0);

/** How the guitar sounds a note: `clean` without the amp driven, `shake` in waves a second, 0 for none; left out, long notes shake by themselves. */
export function leadOf(n: Pick<RiffNote, "at" | "beats" | "midi" | "how" | "from" | "fret">, { clean = false, shake, level = 0.86 }: { clean?: boolean; shake?: number; level?: number } = {}): Extract<BandNote, { player: "lead" }> {
  const bend = bendOf(n.how);
  const soft = n.how === "h" || n.how === "p";
  return {
    player: "lead",
    at: n.at,
    midi: n.midi,
    beats: n.beats,
    level: soft ? level * 0.8 : level,
    ...(clean ? { clean } : {}),
    ...(soft ? { soft } : {}),
    ...(n.how === "s" && n.from !== null ? { slid: n.from - n.fret } : {}),
    ...(bend !== 0 ? { bend, ...(n.how === "r2" ? { back: true } : {}) } : {}),
    ...(shake === undefined ? {} : { shake: n.how === "v" ? shake : 0 }),
  };
}

const samePlace = (a: JamSpot, b: JamSpot): boolean => a.string === b.string && a.fret === b.fret;
/** The places of some notes, each once, in the order they are first played. */
export const placesOf = (notes: readonly JamSpot[]): JamSpot[] => notes.filter((n, i) => notes.findIndex((m) => samePlace(m, n)) === i).map(({ string, fret }) => ({ string, fret }));

/** What sounds at a beat and what comes after it, by the numbers of their places; notes that are struck together are together. `after` is for what comes round again. */
export function soundingAt(notes: readonly RiffNote[], places: readonly JamSpot[], beat: number, round: boolean): { now: number[]; next: number[] } {
  const numbers = (some: readonly RiffNote[]): number[] => [...new Set(some.map((n) => places.findIndex((p) => samePlace(p, n))))].filter((i) => i >= 0);
  const near = beat + 1e-6;
  const now = notes.filter((n) => n.at <= near && near < n.at + n.beats);
  const struck = Math.max(-1, ...now.map((n) => n.at));
  const coming = notes.find((n) => n.at > near) ?? (round ? notes[0] : undefined);
  return { now: numbers(now.filter((n) => n.at === struck)), next: coming === undefined ? [] : numbers(notes.filter((n) => n.at === coming.at)) };
}

export interface NeckLook {
  handedness: Handedness;
  /** The frets that are shaded. */
  from: number;
  to: number;
  /** What stands in a place: a root, another note of the piece, or a finger. */
  markOf(at: JamSpot & { midi: number; finger: RiffFinger }): RiffMark;
  /** A note of the scale the piece is made of, as it is called; `undefined` for any other. */
  scaleAt?(midi: number): { label: string; root: boolean } | undefined;
  words: string;
}

/** The neck of a piece. The scale is on it too where there is one: by name round the hand, and as dots elsewhere. */
export function riffNeck(guitar: Instrument, notes: readonly RiffNote[], { handedness, from, to, markOf, scaleAt, words }: NeckLook): RiffNeck {
  const hiFret = Math.min(LAST_FRET, Math.max(LEAST_FRETS, to + 1));
  const places = placesOf(notes);
  const marks: RiffMark[] = [];
  const elsewhere: JamSpot[] = [];
  if (scaleAt !== undefined) {
    guitar.tuning.forEach((open, i) => {
      for (let fret = 0; fret <= hiFret; fret++) {
        const at = { string: i + 1, fret };
        const found = scaleAt(open + fret);
        if (found === undefined || places.some((p) => samePlace(p, at))) continue;
        if (fret < from || fret > to) elsewhere.push(at);
        // With nothing else on the neck the scale is what is played.
        else marks.push({ ...at, is: notes.length === 0 && found.root ? "root" : "scale", label: found.label });
      }
    });
  }
  for (const place of places) {
    const note = notes.find((n) => samePlace(n, place));
    if (note !== undefined) marks.push(markOf(note));
  }
  return {
    neck: neckVM({ instrument: guitar, viewport: { loFret: 0, hiFret }, orientation: "horizontal", handedness }),
    from,
    to,
    marks,
    elsewhere,
    places,
    words,
  };
}

/** The tab of a piece, all of its bars beside each other. */
export function riffTab(notes: readonly RiffNote[], strings: number, bars: number): TabRibbonVM {
  const beats = bars * BEATS_TO_A_BAR;
  const x = (beat: number): number => beat / beats;
  const glyphs: RibbonGlyph[] = [];
  const last = new Map<number, RiffNote>();
  for (const n of notes) {
    const before = last.get(n.string);
    const at = { string: n.string, x: x(n.at) };
    const bend = bendOf(n.how);
    if (bend > 0) glyphs.push({ kind: "bend", ...at, text: bendAmountText(bend) });
    if (n.how === "r2") glyphs.push({ kind: "release", string: n.string, x: x(n.at + n.beats / 2) });
    if (n.how === "v") glyphs.push({ kind: "vibrato", ...at, x2: x(n.at + n.beats) });
    if ((n.how === "h" || n.how === "p") && before !== undefined) glyphs.push({ kind: "slur", string: n.string, x: x(before.at), x2: x(n.at), text: n.how === "h" ? "H" : "P" });
    if (n.how === "s" && n.from !== null) glyphs.push({ kind: "slide", string: n.string, x: x(Math.max(0, n.at - 0.5)), x2: x(n.at), text: n.from <= n.fret ? "/" : "\\" });
    last.set(n.string, n);
  }
  return {
    lines: strings,
    bars: Array.from({ length: bars }, (_, index): RibbonBar => {
      const inBar = notes.filter((n) => Math.floor(n.at / BEATS_TO_A_BAR + 1e-6) === index);
      const times = [...new Set(inBar.map((n) => n.at))];
      return {
        index,
        sourceBar: index,
        label: String(index + 1),
        x0: index / bars,
        x1: (index + 1) / bars,
        columns: times.map((at) => ({
          tick: Math.round(at * TICKS),
          x: x(at),
          frets: inBar.filter((n) => n.at === at).map((n) => ({ string: n.string, text: String(n.fret), eventId: `${Math.round(n.at * TICKS)}/${n.string}` as const })),
        })),
      };
    }),
    glyphs: glyphs.sort((a, b) => a.x - b.x),
    playheadX: 0,
    loop: null,
  };
}

/** Pairs in a shuffle: the second comes at the last third of the beat, and what is between them goes along. What is in threes already stays. */
export function swung(at: number): number {
  const beat = Math.floor(at + 1e-6);
  const part = at - beat;
  const near = (x: number): boolean => Math.abs(part - x) < 1e-3;
  return beat + (near(0.5) ? 2 / 3 : near(0.25) ? 1 / 3 : near(0.75) ? 5 / 6 : part);
}
/** The written beat of a heard one, so that the tab goes along evenly. A beat in threes is heard as it is written. */
export function unswung(at: number, notes: readonly Pick<RiffNote, "at">[] = []): number {
  const beat = Math.floor(at);
  const part = at - beat;
  const inThrees = notes.some((n) => Math.floor(n.at + 1e-6) === beat && [1 / 3, 2 / 3].some((third) => Math.abs(n.at - beat - third) < 1e-3));
  return inThrees ? at : beat + (part < 2 / 3 ? part * 0.75 : 0.5 + (part - 2 / 3) * 1.5);
}
/** The same notes as a shuffle plays them. */
export const inSwing = <T extends { at: number; beats: number }>(notes: readonly T[]): T[] => notes.map((n) => ({ ...n, at: swung(n.at), beats: swung(n.at + n.beats) - swung(n.at) }));
