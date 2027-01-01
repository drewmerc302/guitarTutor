/**
 * What the band of the Jam page plays in a funk, for a vamp of four bars in any key: each player's notes for a round of
 * it, in beats. The drums and the bass begin; the guitars come in, then the piano, then everybody; it falls back to
 * almost nothing and comes up again. Pure, like the ballad (jamBallad.ts).
 */

import type { ChordSymbol, Key } from "@gt/contracts";
import { CHORDS, SCALES, pc } from "@gt/theory";
import type { BandNote } from "../audio/band";
import { BEATS_TO_A_BAR, closeTo, mod12 } from "./jamBallad";

/** The rounds from the top: what each is called, and how full it is, of 100. */
export const FUNK: readonly { name: "Groove" | "Guitar" | "Keys" | "Full band" | "Bridge" | "Break" | "Rise"; full: number }[] = [
  { name: "Groove", full: 35 },
  { name: "Guitar", full: 45 },
  { name: "Guitar", full: 55 },
  { name: "Keys", full: 70 },
  { name: "Full band", full: 90 },
  { name: "Full band", full: 90 },
  { name: "Bridge", full: 75 },
  { name: "Bridge", full: 85 },
  { name: "Break", full: 20 },
  { name: "Rise", full: 60 },
  { name: "Full band", full: 100 },
  { name: "Full band", full: 100 },
];
/** After the last round it begins again. */
export const FUNK_AGAIN = 0;

/** The second sixteenth of a pair comes this much late, in beats: a hand that leans, not a shuffle. */
export const LEAN = 0.022;
const SIXTEENTHS = 16;

const LOW_E = 28;
/** The bass takes a root lower where it would be over this one: an octave up from there it still sounds like a bass. */
const BASS_TOP = 39;
/** Funk is led by the bass: it digs in more than in the other styles. */
const DIGS_IN = 1.35;
/** The piano stands further back than in the ballad. */
const KEYS_LEVEL = 0.55;

/** The lowest note of a pitch class that is not under `from`. */
const over = (from: number, pitch: number): number => from + mod12(pitch - from);

/** The notes the players take for a chord, and the steps from its root that they move by. */
export interface FunkVoicing {
  bass: number;
  third: number;
  /** The seventh, or the sixth where the key does not have the small seventh of the chord. */
  seventh: number;
  /** The fourth, or the third where the key does not have the fourth. */
  fourth: number;
  /** The four thin strings of the guitar, as one hand holds them. */
  strings: readonly number[];
  keys: readonly number[];
  keysHigh: readonly number[];
  /** The left hand of the clavinet, and the two notes of its right hand that tell the chord. */
  low: number;
  two: readonly number[];
  organ: readonly number[];
}

/** How a chord is voiced in a key. The vamps are Dorian in a minor key and Mixolydian in a major one, and what the players add to a chord is from there. */
export function funkVoicing(chord: ChordSymbol, key: Key): FunkVoicing {
  const root = pc(chord.root);
  const tonic = pc(key.tonic);
  const has = CHORDS[chord.quality].intervals;
  const mode = SCALES[SCALES[key.mode].intervals.includes(3) ? "dorian" : "mixolydian"].intervals;
  const inMode = (step: number): boolean => mode.includes(mod12(root + step - tonic));
  const minor = has.includes(3);
  const third = minor ? 3 : 4;
  const seventh = has.includes(10) || inMode(10) ? 10 : 9;
  const on = (...steps: number[]): number[] => steps.map((s) => mod12(root + s));
  const home = over(LOW_E, tonic);
  const bass = home + mod12(root - tonic);
  // A minor seventh has its root on the thinnest string; the others have their fifth there.
  const top = over(minor ? 64 : root === tonic ? 59 : 57, root);
  return {
    bass: bass > BASS_TOP ? bass - 12 : bass,
    third,
    seventh,
    fourth: inMode(5) ? 5 : third,
    strings: minor ? [top - 14, top - 9, top - 5, top] : [top - 8, top - 12 + seventh, top + 2, top + 7],
    keys: closeTo(on(third, 7, seventh, 2), 62),
    keysHigh: closeTo(minor || seventh === 9 ? on(third, 7, seventh, 2) : on(third, 9, seventh, 2), 67),
    low: over(43, root),
    two: closeTo(on(third, seventh), 61),
    organ: closeTo(on(0, third, seventh), 69),
  };
}

type Piece = Extract<BandNote, { player: "drums" }>["piece"];
/** A place in sixteenths of the bar, and what is played there. */
type Placed<T extends readonly unknown[]> = readonly (readonly [number, ...T])[];

/** The drums lead over two beats into the next round, or over the last three sixteenths. */
const BIG_FILL: Placed<[Piece, number]> = [[8, "snare", 0.6], [9, "snare", 0.35], [10, "snare", 0.75], [11, "tom-high", 0.75], [12, "tom-high", 0.6], [13, "tom-low", 0.8], [14, "tom-low", 0.65], [15, "snare", 0.95]];
const SMALL_FILL: Placed<[Piece, number]> = [[13, "snare", 0.45], [14, "snare", 0.8], [15, "snare", 0.55]];

/** One muted string, the same over every chord: two bars that come round and round, in steps from the tonic. */
const LINE: Readonly<Record<"minor" | "major", readonly [Placed<[number]>, Placed<[number]>]>> = {
  minor: [[[0, 12], [3, 10], [4, 12], [7, 15], [8, 12], [11, 10], [14, 7]], [[0, 12], [3, 10], [4, 12], [7, 7], [8, 10], [11, 5], [12, 7]]],
  major: [[[0, 12], [3, 9], [4, 12], [7, 14], [8, 12], [11, 9], [14, 7]], [[0, 12], [3, 9], [4, 12], [7, 7], [8, 9], [11, 4], [12, 7]]],
};

/** The clavinet: the left hand on the low note, the right hand between the beats, and keys that are hardly touched. With how long, in sixteenths. */
const CLAV: readonly [Placed<["low" | "high" | "fifth" | "seventh" | "two" | "dead", number]>, Placed<["low" | "high" | "fifth" | "seventh" | "two" | "dead", number]>] = [
  [[0, "low", 1.6], [1, "dead", 0.16], [3, "two", 0.9], [4, "dead", 0.16], [6, "high", 1.6], [9, "dead", 0.16], [10, "two", 0.8], [11, "two", 1.4], [13, "dead", 0.16], [14, "high", 0.9], [15, "dead", 0.16]],
  [[0, "low", 1.6], [1, "dead", 0.16], [3, "two", 0.9], [5, "dead", 0.16], [6, "high", 0.9], [7, "two", 1], [9, "dead", 0.16], [10, "low", 0.9], [11, "two", 1.6], [13, "dead", 0.16], [14, "fifth", 0.9], [15, "seventh", 0.9]],
];

/** The notes of one round, in the order they start. `round` is its place in {@link FUNK}. */
export function funkRound(chords: readonly ChordSymbol[], key: Key, round: number): BandNote[] {
  const name = FUNK[round]?.name ?? "Groove";
  /** How many rounds of this name came before it. */
  const before = FUNK.slice(0, round).filter((r) => r.name === name).length;
  const inMinor = SCALES[key.mode].intervals.includes(3);
  const voicings = chords.map((c) => funkVoicing(c, key));
  const full = name === "Full band";
  const down = name === "Break";
  const rises = name === "Rise";
  const bridge = name === "Bridge";
  const organ = bridge || (full && round > FUNK.findIndex((r) => r.name === "Break"));
  const line = full || bridge || name === "Keys" || (name === "Guitar" && before > 0);
  const lineFrom = over(52, pc(key.tonic));
  const out: BandNote[] = [];

  voicings.forEach((v, bar) => {
    const r = v.bass;
    const next = voicings[(bar + 1) % voicings.length]?.bass ?? r;
    const second = bar % 2 === 1;
    const end = bar === voicings.length - 1;
    const at = (s: number): number => bar * BEATS_TO_A_BAR + s / 4 + (s % 2 === 1 ? LEAN : 0);

    // The drums: sixteenths on the hat, the snare on two and four, and soft snares in between.
    const hit = (piece: Piece, s: number, velocity: number, late = 0): void => void out.push({ player: "drums", at: at(s), piece, velocity: velocity * 0.93, late });
    const fill = !end || down ? "none" : rises || name === "Keys" || ((full || bridge) && before % 2 === 1) ? "big" : "small";
    const until = fill === "big" ? 8 : fill === "small" ? 13 : SIXTEENTHS;
    const loud = down ? 0.7 : rises ? 0.72 + 0.07 * bar : full ? 1 : 0.88;
    const opens = down ? [] : second ? [14] : full ? [6, 14] : [];
    for (let s = 0; s < until; s++) {
      if (opens.includes(s)) hit("hat-open", s, 0.55 * loud);
      // The open hat rings until the next eighth, and the drums and the bass alone have eighths only.
      else if (!opens.includes(s - 1) && (name !== "Groove" || s % 2 === 0)) hit("hat-closed", s, (s % 4 === 0 ? 0.64 : s % 4 === 2 ? 0.52 : 0.27) * loud);
    }
    for (const s of down ? [0, 10] : second ? [0, 3, 10, 13] : [0, 6, 10]) if (s < until) hit("kick", s, (s === 0 ? 1 : 0.8) * loud);
    if (down) hit("snare", 12, 0.6);
    else {
      for (const s of [4, 12]) if (s < until) hit("snare", s, 0.96 * loud, 0.005);
      for (const s of second ? [7, 9, 15] : [7, 9]) if (s < until) hit("snare", s, s === 9 ? 0.2 : 0.14);
    }
    if (fill !== "none") for (const [s, piece, velocity] of fill === "big" ? BIG_FILL : SMALL_FILL) hit(piece, s, velocity);
    if (fill === "big") for (const s of [8, 12]) hit("kick", s, 0.75);
    if (bar === 0 && (full || bridge || name === "Groove" || name === "Keys")) hit("crash", 0, full || bridge ? 0.85 : 0.45);

    // The bass: on the one with the kick, then up to the seventh and the octave. The rest is space and dead notes.
    const bass = (s: number, midi: number, sixteenths: number, level: number): void => void out.push({ player: "bass", at: at(s), midi, beats: sixteenths / 4, level: level * DIGS_IN });
    const dead = (s: number): void => void out.push({ player: "bass", at: at(s), midi: r, beats: 0.05, level: 0.42, dead: true });
    const from = next > r ? -1 : 1;
    if (down) {
      bass(0, r, 3, 0.85);
      bass(10, r + v.seventh, 1, 0.6);
      bass(11, r + 12, 1.6, 0.7);
      if (next !== r) bass(15, next + from, 0.9, 0.6);
    } else if (!second) {
      bass(0, r, 2, 0.95);
      dead(3);
      bass(6, r + v.seventh, 0.8, 0.72);
      bass(7, r + 12, 1.3, 0.82);
      bass(10, r, 1.4, 0.82);
      dead(12);
      bass(13, r + v.fourth, 0.8, 0.62);
      if (next === r) bass(14, r + 7, 1.2, 0.74);
      else {
        bass(14, r + 7, 0.9, 0.74);
        bass(15, next + from, 0.9, 0.7);
      }
    } else {
      bass(0, r, 1.4, 0.95);
      dead(2);
      bass(3, r, 0.8, 0.72);
      dead(5);
      bass(6, r + 12, 0.8, 0.8);
      bass(7, r + v.seventh, 1, 0.66);
      if (full && before % 2 === 1) {
        bass(9, r + 7, 0.8, 0.7);
        bass(10, r + v.seventh, 0.9, 0.78);
        bass(11, r + 7, 0.8, 0.64);
        bass(12, r + v.fourth, 0.9, 0.7);
      } else {
        bass(10, r + 7, 1.3, 0.78);
        dead(12);
      }
      bass(13, r + v.third, 0.8, 0.68);
      if (next === r) bass(14, r + v.fourth, 1.4, 0.7);
      else {
        bass(14, next + 2 * from, 0.9, 0.72);
        bass(15, next + from, 0.9, 0.76);
      }
    }

    // The scratch guitar: the hand never stops, and the chord is let out in a few places only.
    if (name !== "Groove") {
      const chordAt = down ? [] : second ? (full ? [2, 3, 7, 10, 11] : [2, 3, 10, 11]) : full ? [2, 3, 6, 11, 14] : [2, 3, 11];
      const rests = down ? [0, 1, 4, 5, 8, 9, 12, 13] : [0, 5, 8];
      for (let s = 0; s < SIXTEENTHS; s++) {
        const up = s % 2 === 1;
        if (chordAt.includes(s)) out.push({ player: "scratch", at: at(s), midis: v.strings, beats: (s === 14 ? 1.6 : s === 11 ? 1.2 : 0.55) / 4, level: 0.44 * (up ? 0.88 : 1), up, how: s === 14 || (s === 10 && second) ? "slid" : "plain" });
        else if (!rests.includes(s)) out.push({ player: "scratch", at: at(s), midis: v.strings, beats: 0.05, level: (s % 4 === 0 ? 0.34 : 0.25) * (down ? 0.8 : 1), up, how: "dead" });
      }
    }
    if (line) for (const [s, step] of LINE[inMinor ? "minor" : "major"][second ? 1 : 0]) out.push({ player: "line", at: at(s), midi: lineFrom + step, beats: 0.2, level: s % 4 === 0 ? 0.42 : 0.36 });

    // The piano: one finger a little after the other, and the top note a little louder.
    const keys = (s: number, notes: readonly number[], sixteenths: number, velocity: number): void =>
      notes.forEach((midi, i) => void out.push({ player: "keys", at: at(s), midi, beats: sixteenths / 4, velocity: velocity + (i === notes.length - 1 ? 7 : 0), late: i * 0.006, level: KEYS_LEVEL }));
    if (down) keys(0, second ? v.keysHigh : v.keys, 14, 66);
    else if (rises) for (const s of [3, 7, 11]) keys(s, v.keys, 1, 70 + 5 * bar);
    else if (full || bridge || name === "Keys") {
      if (second) {
        keys(0, v.keys, 1, 84);
        keys(6, full ? v.keysHigh : v.keys, 1, 80);
        keys(7, full ? v.keysHigh : v.keys, 3, 86);
      } else keys(3, v.keys, full ? 4 : 9, 78);
    }

    // In the bridge the clavinet waits for the second time.
    if (full || rises || (bridge && before > 0)) {
      const level = rises ? 0.55 + 0.08 * bar : 0.85;
      const steps = { low: 0, high: 12, fifth: 7, seventh: v.seventh, dead: 0 };
      for (const [s, what, sixteenths] of CLAV[second ? 1 : 0]) {
        const midis = what === "two" ? v.two : [v.low + steps[what]];
        out.push({ player: "clav", at: at(s), midis, beats: sixteenths / 4, level: level * (what === "dead" ? 0.4 : what === "two" ? 0.72 : 0.9), open: what === "dead" ? 0.4 : 1 });
      }
    }
    // The organ holds a chord under the last rounds, and swells up to the next one.
    if (organ && voicings[bar - 1]?.bass !== r) {
      const bars = next === r ? 2 : 1;
      out.push({ player: "organ", at: bar * BEATS_TO_A_BAR, midis: v.organ, beats: bars * BEATS_TO_A_BAR - 0.2, from: 0.22, level: 0.62, fast: bar > 0 });
    }
  });
  return out.sort((a, b) => a.at - b.at);
}
