/**
 * What the band of the Jam page plays in a blues shuffle, for any blues in any key: each player's notes for a round of
 * it, in beats. It begins with the drums, the bass and the shuffle guitar; the piano comes in, then everybody; then the
 * band stops on the first beat of four bars and builds up again. Pure, like the ballad (jamBallad.ts).
 */

import type { ChordSymbol, Key } from "@gt/contracts";
import { CHORDS, SCALES, pc } from "@gt/theory";
import type { BandNote } from "../audio/band";
import { BEATS_TO_A_BAR, closeTo, mod12 } from "./jamBallad";

/** The rounds from the top: what each is called, and how full it is, of 100. */
export const SHUFFLE: readonly { name: "Groove" | "Piano" | "Full band" | "Bridge" | "Stops"; full: number }[] = [
  { name: "Groove", full: 45 },
  { name: "Piano", full: 60 },
  { name: "Full band", full: 100 },
  { name: "Bridge", full: 75 },
  { name: "Stops", full: 35 },
  { name: "Full band", full: 100 },
];
/** After the last round it begins again. */
export const SHUFFLE_AGAIN = 0;

/** Where the second note of a pair falls in the beat: a little before its last third, as a hand plays it. */
export const SECOND = 0.655;
const THIRD = 1 / 3;

/** The low E of a bass and of a guitar. */
const LOW_E = 28;
const GUITAR_LOW_E = 40;
/** The bass takes a root lower where it would be over this one: from there it still climbs an octave. */
const BASS_TOP = 41;

/** The notes the players take for a chord. */
export interface ShuffleVoicing {
  /** Of the chord, or of the key it is in: a walk over it goes through its third. */
  minor: boolean;
  bass: number;
  /** The lowest note of the shuffle guitar. */
  low: number;
  keys: readonly number[];
  keysHigh: readonly number[];
  organ: readonly number[];
  organHigh: readonly number[];
  chop: readonly number[];
}

/** How a chord is voiced in a key. A seventh chord of a major blues has its ninth and now and then its sixth; in a minor key only what the key or the chord has. */
export function shuffleVoicing(chord: ChordSymbol, key: Key): ShuffleVoicing {
  const root = pc(chord.root);
  const tonic = pc(key.tonic);
  const minor = CHORDS[chord.quality].intervals.includes(3);
  const third = minor ? 3 : 4;
  const inMinor = SCALES[key.mode].intervals.includes(3);
  const top = minor || !inMinor ? 2 : 0;
  const on = (...steps: number[]): number[] => steps.map((s) => mod12(root + s));
  const over = LOW_E + mod12(tonic - LOW_E) + mod12(root - tonic);
  return {
    minor,
    bass: over > BASS_TOP ? over - 12 : over,
    low: GUITAR_LOW_E + mod12(root - GUITAR_LOW_E),
    keys: closeTo(on(third, 7, 10, top), 61),
    keysHigh: closeTo(inMinor ? on(third, 7, 10, 0) : on(third, 9, 10, 2), 66),
    organ: closeTo(on(0, third, 10), 64),
    organHigh: closeTo(on(third, 7, 10), 67),
    chop: closeTo(on(third, 10, top, 7), 65),
  };
}

/** The four beats of the bass: up the chord, back down over its second bar, and a half step into a root that is another one. */
function bassLine({ bass: r, minor }: ShuffleVoicing, next: number, inMinor: boolean, { simple, second }: { simple: boolean; second: boolean }): readonly [number, number, number, number] {
  const into = next === r ? undefined : next > r ? next - 1 : next + 1;
  const fourth = into ?? r + (inMinor ? 10 : 9);
  if (simple) return [r, r, r + 7, fourth];
  if (second) return into === undefined ? (minor ? [r + 10, r + 7, r + 5, r + 3] : [r + 10, r + 9, r + 7, r + 4]) : [r + 12, r + 10, r + 7, into];
  return [r, r + (minor ? 3 : 4), r + 7, fourth];
}

type Piece = Extract<BandNote, { player: "drums" }>["piece"];

/** The drums lead back in over two beats, in threes, louder and louder. */
const BACK_IN: readonly (readonly [Piece, number])[] = [["snare", 0.45], ["snare", 0.4], ["snare", 0.55], ["snare", 0.7], ["tom-high", 0.75], ["tom-low", 0.95]];
const BIG_FILL: readonly Piece[] = ["snare", "snare", "tom-high", "tom-high", "tom-low", "snare"];

/** Where the piano answers, and for how long: never in the same place two bars running. */
const ANSWERS: readonly (readonly (readonly [number, number])[])[] = [
  [[SECOND, 0.3], [2 + SECOND, 0.9]],
  [[1, 0.35], [1 + SECOND, 0.3], [3 + SECOND, 0.3]],
  [[0, 0.9], [2 + SECOND, 0.3]],
  [[SECOND, 0.8], [3, 0.35], [3 + SECOND, 0.3]],
];

/** The piano stands further back than in the ballad: here the guitar carries the band. */
const KEYS_LEVEL = 0.6;

/** The notes of one round, in the order they start. `round` is its place in {@link SHUFFLE}. */
export function shuffleRound(chords: readonly ChordSymbol[], key: Key, round: number): BandNote[] {
  const name = SHUFFLE[round]?.name ?? "Groove";
  const bars = chords.length;
  const inMinor = SCALES[key.mode].intervals.includes(3);
  const voicings = chords.map((c) => shuffleVoicing(c, key));
  const full = name === "Full band";
  /** Eight bars with no shuffle on the ride: the organ and the short chords carry it. */
  const bridge = name === "Bridge";
  /** The last round before it begins again has the organ high from the start, and the piano in other places. */
  const last = full && round === SHUFFLE.length - 1;
  const out: BandNote[] = [];

  voicings.forEach((v, bar) => {
    const start = bar * BEATS_TO_A_BAR;
    const end = bar === bars - 1;
    /** Its place in a line of four bars. */
    const inLine = bar % 4;
    const stops = name === "Stops" && bar < 4;
    const low = name === "Stops" && bar >= 4 && bar < 8;
    const rising = name === "Stops" && bar >= 8;
    const root = voicings[(bar + 1) % bars]?.bass ?? v.bass;
    const second = bar % 2 === 1 && voicings[bar - 1]?.bass === v.bass;

    const hit = (piece: Piece, at: number, velocity: number, late = 0): void => void out.push({ player: "drums", at: start + at, piece, velocity, late });
    const bass = (midi: number, at: number, beats: number, level: number): void => void out.push({ player: "bass", at: start + at, midi, beats, level });
    /** A chord on the piano: one finger a little after the other, and the top note a little louder. */
    const keys = (notes: readonly number[], at: number, beats: number, velocity: number): void =>
      notes.forEach((midi, i) => void out.push({ player: "keys", at: start + at, midi, beats, velocity: velocity + (i === notes.length - 1 ? 7 : 0), late: i * 0.008, level: KEYS_LEVEL }));
    const chop = (at: number, beats: number, level: number, up = false): void => void out.push({ player: "chop", at: start + at, midis: v.chop, beats, level, up });
    const boogie = (midis: readonly number[], at: number, beats: number, level: number, muted: boolean): void => void out.push({ player: "boogie", at: start + at, midis, beats, level, muted });
    const organ = (midis: readonly number[], beats: number, from: number, level: number, fast?: boolean): void => void out.push({ player: "organ", at: start, midis, beats, from, level, ...(fast === undefined ? {} : { fast }) });

    if (stops) {
      // The band plays the first beat and leaves the rest of the bar to the one who plays over it.
      bass(v.bass, 0, 0.6, 0.95);
      boogie([v.low, v.low + 7, v.low + 12], 0, 0.5, 0.52, false);
      keys(v.keysHigh, 0, 0.5, 96);
      organ(v.organHigh, 0.45, 0.85, 0.85);
      chop(0, 0.35, 0.44);
      hit("kick", 0, 1);
      hit("snare", 0, 0.85);
      if (bar < 3) for (const b of [1, 2, 3]) hit("hat-closed", b, 0.42);
      else {
        hit("hat-closed", 1, 0.42);
        BACK_IN.forEach(([piece, velocity], i) => hit(piece, 2 + i * THIRD, velocity));
        if (root !== v.bass) bass(root > v.bass ? root - 1 : root + 1, 3 + SECOND, 0.3, 0.7);
      }
      return;
    }

    // The drums: the hats or the ride keep the pairs, and soft snares lie between the beats.
    const short = !end && (bar === 7 ? name !== "Stops" : bar === 3 && full);
    const loud = low ? 0.62 : rising ? 0.8 + 0.06 * (bar - 8) : full ? 1 : bridge ? 0.92 : 0.84;
    for (let b = 0; b < (end ? 2 : short ? 3 : 4); b++) {
      const back = b % 2 === 1;
      if (full) {
        hit("ride", b, back ? 0.8 : 0.66);
        hit("ride", b + SECOND, back ? 0.46 : 0.4);
        if (back) hit("hat-closed", b, 0.3);
      } else {
        hit("hat-closed", b, (back ? 0.66 : 0.56) * loud);
        hit("hat-closed", b + SECOND, 0.36 * loud);
      }
      hit("kick", b, (b === 0 ? 0.95 : b === 2 ? 0.86 : 0.42) * loud);
      if (back) hit("snare", b, 0.94 * loud, 0.008);
      if (!low && (full || bar % 2 === 1)) hit("snare", b + SECOND, full ? 0.2 : 0.15);
    }
    if (end) {
      BIG_FILL.forEach((piece, i) => hit(piece, 2 + i * THIRD, 0.55 + 0.08 * i));
      hit("kick", 2, 0.8 * loud);
      hit("kick", 3, 0.85 * loud);
    } else if (short) {
      hit("kick", 3, 0.5 * loud);
      hit("snare", 3, 0.9 * loud, 0.006);
      hit("snare", 3 + THIRD, 0.45 * loud);
      hit("snare", 3 + 2 * THIRD, 0.75 * loud);
    } else if (inLine === 1) hit("kick", 2 + SECOND, 0.7 * loud);
    if (bar === 0) hit("crash", 0, full ? 0.9 : bridge ? 0.75 : 0.5);
    if (rising && bar === 8) hit("crash", 0, 0.45);

    bassLine(v, root, inMinor, { simple: name === "Groove" || low, second }).forEach((midi, b) => {
      bass(midi, b, 0.6, (b === 0 ? 0.9 : 0.8) * (low ? 0.82 : 1));
      // The second note of a pair pushes into the next beat, now and then.
      if (!low && (full ? b !== 1 : b % 2 === 1)) bass(midi, b + SECOND, 0.26, 0.5);
    });

    // The shuffle guitar: the fifth and the sixth over the root, and the seventh on the way back. A minor key has no sixth to spare.
    const climbs = full || inLine >= 2;
    (inMinor ? (climbs ? [7, 10, 12, 10] : [7, 10, 7, 10]) : climbs ? [7, 9, 10, 9] : [7, 9, 7, 9]).forEach((top, b) => {
      const back = b % 2 === 1;
      const level = (low ? 0.24 : full ? 0.36 : 0.34) * (back ? 1.1 : 1);
      boogie([v.low, v.low + top], b, 0.5, level, low || !back || !full);
      boogie([v.low, v.low + top], b + SECOND, 0.2, level * 0.72, true);
    });

    if (name !== "Groove") {
      for (const [at, beats] of ANSWERS[(bar + (last ? 2 : full ? 1 : 0)) % ANSWERS.length] ?? []) keys(full && inLine === 3 ? v.keysHigh : v.keys, at, beats, (low ? 62 : 76) + (at % 1 === 0 ? 0 : 6));
    }
    if (full || rising || bridge) {
      for (const b of [1, 3]) chop(b, 0.22, 0.36);
      if (bar % 2 === 1) chop(2 + SECOND, 0.16, 0.24, true);
    }
    // The organ is held, and swells at full speed into the next line.
    if (full || bridge || name === "Stops") {
      const swells = inLine === 3;
      organ(full && (last || bar >= 4) ? v.organHigh : bridge && bar >= 4 ? v.organHigh : v.organ, 3.9, low ? 0.42 : 0.5, (low ? 0.42 : 0.55) * (swells ? 1.45 : 1), swells ? true : inLine === 1 ? false : undefined);
    }
  });
  return out.sort((a, b) => a.at - b.at);
}
