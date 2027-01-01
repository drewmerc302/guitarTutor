/**
 * What the band of the Jam page plays in a ballad, for any chords in any key: each player's notes for a round of them,
 * in beats. It builds up from the piano alone to everybody, falls back, and comes up again. Pure: the same chords and
 * the same round give the same notes, and how they sound is the band's (audio/band.ts).
 */

import type { ChordSymbol, Key } from "@gt/contracts";
import { CHORDS, SCALES, pc } from "@gt/theory";
import type { BandNote } from "../audio/band";

/** The rounds from the top: what each is called, and how full it is, of 100. */
export const BALLAD: readonly { name: "Intro" | "Verse" | "Chorus" | "Bridge" | "Break"; full: number }[] = [
  { name: "Intro", full: 20 },
  { name: "Verse", full: 40 },
  { name: "Verse", full: 50 },
  { name: "Verse", full: 60 },
  { name: "Chorus", full: 90 },
  { name: "Chorus", full: 100 },
  { name: "Bridge", full: 45 },
  { name: "Bridge", full: 65 },
  { name: "Break", full: 30 },
  { name: "Chorus", full: 100 },
];
/** After the last round it goes on from this one: an intro is heard once. */
export const BALLAD_AGAIN = 1;

export const BEATS_TO_A_BAR = 4;

/** The notes the players take for a chord. */
export interface Voicing {
  bass: number;
  /** The left hand of the piano, its right hand, and the right hand an inversion higher. */
  left: readonly number[];
  right: readonly number[];
  high: readonly number[];
  /** The picked guitar, a note to each eighth. */
  arp: readonly number[];
  power: readonly number[];
  pad: readonly number[];
}

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;
/** The low E of a bass, and the note its roots stay under: an octave up from there. */
const LOW_E = 28;
const mean = (notes: readonly number[]): number => notes.reduce((a, b) => a + b, 0) / notes.length;

/** Notes of these pitch classes set close together, as near to `center` as they get. */
export function closeTo(classes: readonly number[], center: number): number[] {
  let best: number[] = [];
  for (const first of classes) {
    for (let low = first + 36; low < 90; low += 12) {
      const notes = classes.map((c) => low + mod12(c - first)).sort((a, b) => a - b);
      if (best.length === 0 || Math.abs(mean(notes) - center) < Math.abs(mean(best) - center)) best = notes;
    }
  }
  return best;
}

/** How a chord is voiced in a key. The piano adds the color that goes with it there: a minor chord its seventh, the major one of the key a ninth, the one on the fourth step its major seventh, the rest nothing. */
export function voicingOf(chord: ChordSymbol, key: Key): Voicing {
  const root = pc(chord.root);
  const minor = CHORDS[chord.quality].intervals.includes(3);
  const third = minor ? 3 : 4;
  // The major key that has the same notes.
  const home = pc(key.tonic) + (SCALES[key.mode].intervals.includes(3) ? 3 : 0);
  const step = mod12(root - home);
  const color = minor ? [third, 7, 10] : step === 0 ? [2, third, 7] : step === 5 ? [third, 7, 11] : [0, third, 7];
  const ninth = !minor && step === 0;

  const bass = LOW_E + mod12(root - LOW_E);
  const low = bass + 12;
  const right = closeTo(color.map((i) => mod12(root + i)), 64);
  const triad = [0, third, 7].map((i) => mod12(root + i));
  const pad = closeTo(triad, 60);
  // One more on top: the note of the chord that is nearest to C5.
  const top = triad.map((c) => 72 + mod12(c - 72 + 6) - 6).sort((a, b) => Math.abs(a - 72) - Math.abs(b - 72))[0] ?? 72;
  const up = ninth ? [low + 14, low + 16] : [low + 12 + third, low + 19];
  return {
    bass,
    left: [low, low + 7],
    right,
    high: [...right.slice(1), (right[0] ?? 0) + 12],
    arp: [low, low + 7, low + 12, up[0] ?? low, up[1] ?? low, up[0] ?? low, low + 12, low + 7],
    power: [low, low + 7, low + 12],
    pad: [...pad, top],
  };
}

/** The last two eighths of the bass before it goes from one root to another: over the notes of the key, and by a half step where the next one is a whole step up. */
export function walk(from: number, to: number, key: Key): readonly [number, number] {
  const scale = SCALES[key.mode].intervals.map((i) => mod12(pc(key.tonic) + i));
  /** The nearest note of the key over or under a note. */
  const beside = (note: number, way: 1 | -1): number => {
    let n = note + way;
    while (!scale.includes(mod12(n))) n += way;
    return n;
  };
  const up = to - from;
  if (up === 0) return [from, from];
  if (up < 0) return [from, beside(to, 1) < from ? beside(to, 1) : up === -2 ? to + 1 : from];
  if (up <= 2) return [from, up === 2 ? from + 1 : from];
  const last = beside(to, -1);
  return up >= 5 ? [beside(last, -1), last] : [from, last > from ? last : from];
}

/** The notes of one round, in the order they start. `round` is its place in {@link BALLAD}. */
export function balladRound(chords: readonly ChordSymbol[], key: Key, round: number): BandNote[] {
  const name = BALLAD[round]?.name ?? "Verse";
  const bars = chords.length;
  const voicings = chords.map((c) => voicingOf(c, key));
  const chorus = name === "Chorus";
  // The round before a change of part, and every chorus after the first, has more in it.
  const more = (name === "Verse" && BALLAD[round + 1]?.name === "Chorus") || (chorus && round !== BALLAD.findIndex((r) => r.name === "Chorus"));
  const verses = name === "Verse" ? round - BALLAD.findIndex((r) => r.name === "Verse") : -1;
  const bridge = name === "Bridge";
  const secondBridge = bridge && BALLAD[round - 1]?.name === "Bridge";
  const out: BandNote[] = [];

  voicings.forEach((v, bar) => {
    const start = bar * BEATS_TO_A_BAR;
    const end = bar === bars - 1;
    const odd = bar % 2 === 1;
    const half = bar >= Math.floor(bars / 2);
    const steps = walk(v.bass, voicings[(bar + 1) % bars]?.bass ?? v.bass, key);

    const key1 = (midi: number, at: number, beats: number, velocity: number, late = 0): void => void out.push({ player: "keys", at: start + at, midi, beats, velocity, late });
    /** A chord on the piano: one finger a little after the other, and the top note a little louder. */
    const keys = (notes: readonly number[], at: number, beats: number, velocity: number, late = 0): void => notes.forEach((m, i) => key1(m, at, beats, velocity + (i === notes.length - 1 ? 6 : 0), late + i * 0.012));
    const bass = (midi: number, at: number, beats: number, level: number): void => void out.push({ player: "bass", at: start + at, midi, beats, level });
    const hit = (piece: Extract<BandNote, { player: "drums" }>["piece"], at: number, velocity: number, late = 0): void => void out.push({ player: "drums", at: start + at, piece, velocity, late });
    const pad = (): void => v.pad.forEach((midi) => void out.push({ player: "pad", at: start, midi, beats: BEATS_TO_A_BAR }));

    if (name === "Intro" || name === "Break") {
      keys(v.left, 0, 3.7, 62);
      keys(v.right, 0, 3.7, 70, 0.02);
      key1(v.high[2] ?? 72, 2.5, 1.3, 58);
      if (odd) key1(v.high[1] ?? 67, 3, 0.9, 52);
      if (name === "Break" || half) bass(v.bass, 0, 3.9, name === "Break" ? 0.66 : 0.62);
    } else if (name === "Verse") {
      keys(v.left.slice(0, 1), 0, 3.6, 60);
      keys(v.right, 0, 1.4, 72);
      keys(v.right, 1.5, 1.9, 60);
      if (odd) keys(v.high.slice(1), 3.5, 0.45, 56);
      const walks = more || end;
      bass(v.bass, 0, 1.4, 0.8);
      bass(v.bass, 1.5, 0.9, 0.62);
      bass(v.bass, 2.5, walks ? 0.45 : 1.4, 0.74);
      if (walks) steps.forEach((m, i) => bass(m, 3 + i / 2, 0.48, 0.66 + 0.05 * i));
    } else if (bridge) {
      // The piano is high and lets each chord ring, over a bass that hardly moves.
      keys(v.high, 0, secondBridge ? 1.9 : 3.7, 76);
      if (secondBridge) keys(v.high, 2, 1.8, 70);
      else key1(v.high[1] ?? 67, 2.5, 1.3, 58);
      bass(v.bass, 0, secondBridge ? 2.4 : 3.8, 0.78);
      if (secondBridge) {
        bass(v.bass, 2.5, 0.45, 0.68);
        steps.forEach((m, i) => bass(m, 3 + i / 2, 0.48, 0.64 + 0.05 * i));
      }
      pad();
    } else {
      keys(v.high, 0, 1.9, 88);
      keys(v.high, 2, 1.4, 78);
      keys(v.high, 3.5, 0.45, 70);
      for (let e = 0; e < 8; e++) bass(e >= 6 && more ? (steps[e - 6] ?? v.bass) : v.bass, e / 2, 0.47, e === 0 ? 0.92 : e % 2 === 1 ? 0.66 : 0.78);
    }

    // The picked guitar: from the second verse on, and with the piano in the break. The first chorus is the loud guitars' own.
    if (verses > 0 || bridge || name === "Break" || (chorus && more)) {
      v.arp.forEach((midi, i) => void out.push({ player: "picked", at: start + i / 2, midi, beats: i === 0 ? 3 : 1.6, level: (i === 0 ? 0.62 : 0.5) * (chorus ? 0.8 : 1) }));
    }
    if (chorus) {
      for (const [at, beats, level] of [[0, 2.42, 0.8], [2.5, 0.95, 0.68], [3.5, 0.44, 0.62]] as const) out.push({ player: "crunch", at: start + at, midis: v.power, beats, level });
      pad();
    }
    if (name === "Break" && half) pad();

    if (name === "Intro") {
      if (half) for (let b = 0; b < 4; b++) hit("hat-closed", b, b === 0 ? 0.4 : 0.3);
      if (end) {
        hit("snare", 3, 0.35);
        hit("snare", 3.5, 0.5);
      }
    } else if (name === "Break") {
      hit("kick", 0, 0.7);
      if (bar < bars - 2) for (let b = 0; b < 4; b++) hit("hat-closed", b, 0.36);
      else {
        // The way back up: eighths, then sixteenths on the snare, louder and louder.
        const hits = end ? 16 : 8;
        for (let i = 0; i < hits; i++) hit("snare", (i * 4) / hits, end ? 0.4 + 0.5 * (i / hits) : 0.2 + 0.16 * (i / hits + 0.4));
        for (let b = 0; b < 4; b++) hit("kick", b, 0.55 + 0.1 * b);
      }
    } else if (bridge) {
      // Half as fast: the snare is on the third beat alone.
      if (bar === 0) hit("crash", 0, 0.5);
      hit("kick", 0, 0.86);
      if (secondBridge || odd) hit("kick", 2.5, 0.6);
      hit("snare", 2, 0.84, 0.009);
      for (let e = 0; e < (secondBridge && end ? 6 : 8); e++) if (secondBridge || e % 2 === 0) hit("ride", e / 2, e % 4 === 0 ? 0.62 : e % 2 === 0 ? 0.5 : 0.3);
      if (secondBridge && end) for (const [b, piece, velocity] of [[3, "tom-high", 0.6], [3.25, "tom-high", 0.5], [3.5, "tom-low", 0.7], [3.75, "tom-low", 0.6]] as const) hit(piece, b, velocity);
    } else {
      const fill = end && more;
      const loud = chorus ? 1 : more ? 0.9 : 0.78;
      const short = end && verses === 1;
      const until = fill ? 2.5 : short ? 3.5 : 4;
      for (const b of chorus ? [0, 1.5, 2, 3.5] : odd ? [0, 2, 2.5] : [0, 1.5, 2]) if (b < until || fill) hit("kick", b, (b === 0 ? 1 : 0.84) * loud);
      for (const b of [1, 3]) if (b < until) hit("snare", b, 0.98 * loud, 0.009);
      // Soft ones around the second and the fourth beat.
      if (verses > 0) for (const b of odd ? [1.75, 2.25] : [2.75]) if (b < until) hit("snare", b, 0.16);
      for (let e = 0; e / 2 < until; e++) {
        if (chorus) hit("ride", e / 2, e % 4 === 0 ? 0.85 : e % 2 === 0 ? 0.72 : 0.42);
        else if (e === 7 && odd && !fill) hit("hat-open", e / 2, 0.55);
        else hit("hat-closed", e / 2, (e % 2 === 0 ? 0.62 : 0.34) * loud);
      }
      if (bar === 0 && (chorus || verses === 0)) hit("crash", 0, chorus ? 0.95 : 0.45);
      if (chorus && more && bar === 2 && bars > 3) hit("crash", 0, 0.6);
      if (fill) for (const [b, piece, velocity] of [[2.5, "snare", 0.75], [2.75, "snare", 0.6], [3, "tom-high", 0.9], [3.25, "tom-high", 0.8], [3.5, "tom-low", 0.95], [3.75, "tom-low", 1]] as const) hit(piece, b, velocity);
      else if (short) for (const [b, velocity] of [[3.5, 0.55], [3.75, 0.75]] as const) hit("snare", b, velocity);
    }
  });
  return out.sort((a, b) => a.at - b.at);
}
