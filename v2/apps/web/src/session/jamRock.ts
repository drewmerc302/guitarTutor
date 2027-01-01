/**
 * What the band of the Jam page plays in a pop rock song, for any chords in any key: each player's notes for a round of
 * them, in beats. Muted guitars drive the verses, the band climbs and stops short, and the chorus opens up. No chord
 * comes before its bar: the neck says to land on the one. Pure, like the ballad (jamBallad.ts).
 */

import type { ChordSymbol, Key } from "@gt/contracts";
import { CHORDS, pc } from "@gt/theory";
import type { BandNote } from "../audio/band";
import { BEATS_TO_A_BAR, closeTo, mod12, voicingOf, walk, type Voicing } from "./jamBallad";

/** The rounds from the top: what each is called, and how full it is, of 100. */
export const ROCK: readonly { name: "Intro" | "Verse" | "Lift" | "Chorus" | "Bridge" | "Break"; full: number }[] = [
  { name: "Intro", full: 25 },
  { name: "Verse", full: 45 },
  { name: "Verse", full: 55 },
  { name: "Lift", full: 70 },
  { name: "Chorus", full: 90 },
  { name: "Chorus", full: 90 },
  { name: "Bridge", full: 60 },
  { name: "Bridge", full: 75 },
  { name: "Break", full: 30 },
  { name: "Lift", full: 70 },
  { name: "Chorus", full: 100 },
  { name: "Chorus", full: 100 },
];
/** After the last round it goes on from this one: an intro is heard once. */
export const ROCK_AGAIN = 1;

/** The bass digs in more than in the ballad, and the piano stands further back. */
const DIGS_IN = 1.3;
const KEYS_LEVEL = 0.6;

/** What the ballad has for a chord, and the notes of the two that are not in it. */
interface RockVoicing extends Voicing {
  /** The root and the fifth, for a muted hand. */
  chug: readonly number[];
  /** The jangly guitar. */
  strum: readonly number[];
  organ: readonly number[];
}

function rockVoicing(chord: ChordSymbol, key: Key): RockVoicing {
  const v = voicingOf(chord, key);
  const triad = [0, CHORDS[chord.quality].intervals.includes(3) ? 3 : 4, 7].map((i) => mod12(pc(chord.root) + i));
  const strum = closeTo(triad, 64);
  return { ...v, chug: v.power.slice(0, 2), strum: [...strum, (strum[0] ?? 0) + 12], organ: closeTo(triad, 69) };
}

type Piece = Extract<BandNote, { player: "drums" }>["piece"];
const FILL: readonly (readonly [number, Piece, number])[] = [[2.5, "snare", 0.8], [2.75, "snare", 0.65], [3, "tom-high", 0.9], [3.25, "tom-high", 0.8], [3.5, "tom-low", 0.95], [3.75, "tom-low", 1]];
/** The loud guitars in a chorus, over two bars: where, how long and how loud. */
const RINGS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0, 1.45, 0.8], [1.5, 0.95, 0.7], [2.5, 1.45, 0.74]],
  [[0, 1.45, 0.8], [1.5, 0.95, 0.7], [2.5, 0.46, 0.66], [3, 0.46, 0.74], [3.5, 0.46, 0.66]],
];
/** The strums of the jangly guitar, down on the beats and up between them: in a verse, and where the band is full. */
const SOFT_STRUMS: readonly (readonly [number, number, number])[] = [[0, 1.4, 0.3], [1.5, 0.9, 0.24], [2.5, 1.4, 0.26]];
const STRUMS: readonly (readonly [number, number, number])[] = [[0, 0.95, 0.4], [1, 0.45, 0.32], [1.5, 0.9, 0.28], [2.5, 0.45, 0.28], [3, 0.45, 0.36], [3.5, 0.45, 0.28]];

/** The notes of one round, in the order they start. `round` is its place in {@link ROCK}. */
export function rockRound(chords: readonly ChordSymbol[], key: Key, round: number): BandNote[] {
  const name = ROCK[round]?.name ?? "Verse";
  const bars = chords.length;
  const voicings = chords.map((c) => rockVoicing(c, key));
  /** How many rounds of this name came before it. */
  const before = ROCK.slice(0, round).filter((r) => r.name === name).length;
  const [intro, verse, lift, chorus, rest] = [name === "Intro", name === "Verse", name === "Lift", name === "Chorus", name === "Break"];
  const bridge = name === "Bridge";
  const secondBridge = bridge && before > 0;
  const secondVerse = verse && before > 0;
  const afterBreak = round > ROCK.findIndex((r) => r.name === "Break");
  const out: BandNote[] = [];

  voicings.forEach((v, bar) => {
    const start = bar * BEATS_TO_A_BAR;
    const end = bar === bars - 1;
    const odd = bar % 2 === 1;
    const half = bar >= bars / 2;
    /** Before a chorus the band stops in the last bar, and its last half beat is silent. */
    const stop = lift && end;
    const steps = walk(v.bass, voicings[(bar + 1) % bars]?.bass ?? v.bass, key);

    // In a lift the drums hold back: the chorus has to open up after it.
    const back = lift ? 0.6 : 0.8;
    const hit = (piece: Piece, at: number, velocity: number, late = 0): void => void out.push({ player: "drums", at: start + at, piece, velocity: velocity * back, late });
    const bass = (midi: number, at: number, beats: number, level: number): void => void out.push({ player: "bass", at: start + at, midi, beats, level: level * DIGS_IN });
    const loud = (at: number, beats: number, level: number): void => void out.push({ player: "crunch", at: start + at, midis: v.power, beats, level: level * (chorus ? 0.42 : 0.3) });
    /** A chord on the piano: one finger a little after the other, and the top note a little louder. */
    const keys = (notes: readonly number[], at: number, beats: number, velocity: number): void =>
      notes.forEach((midi, i) => void out.push({ player: "keys", at: start + at, midi, beats, velocity: velocity + (i === notes.length - 1 ? 6 : 0), late: i * 0.008, level: KEYS_LEVEL }));

    // The loud guitars: muted eighths with a few that ring a little, a chord that is held and climbs, or all of it open.
    if (intro || verse) {
      for (let e = 0; e < 8; e++) {
        const rings = e === 0 || e === 3 || (odd && e === 6);
        out.push({ player: "crunch", at: start + e / 2, midis: v.chug, beats: rings ? 0.42 : 0.3, level: (rings ? 0.42 : 0.29) * (intro ? 0.95 : 0.85), muted: true });
      }
    } else if (lift && bar < bars - 2) loud(0, 3.9, 0.55);
    else if (lift) {
      for (let b = 0; b < (end ? 3 : 4); b++) loud(b, 0.9, (end ? 0.62 : 0.56) + 0.04 * b);
      if (end) loud(3, 0.4, 0.8);
    } else if (chorus) for (const [at, beats, level] of RINGS[odd ? 1 : 0] ?? []) loud(at, beats, level);
    else if (bridge) {
      // One stroke that rings, and the second time two.
      loud(0, secondBridge ? 2.4 : 3.9, 0.8);
      if (secondBridge) loud(2.5, 1.4, 0.72);
    }

    for (const [at, beats, level] of secondVerse || bridge ? SOFT_STRUMS : chorus || lift ? STRUMS : []) {
      if (!stop || at < 3.5) out.push({ player: "jangle", at: start + at, midis: v.strum, beats, level: level * (lift ? 0.6 : 0.8), up: at % 1 !== 0 });
    }

    // The picked guitar with its echo: on the way into the song, in the break, and over the last choruses.
    if (rest || (verse && before === 0 && half) || (chorus && afterBreak)) {
      [2, 4, 3, 4, 2, 4, 3, 1].forEach((string, i) => void out.push({ player: "picked", at: start + i / 2, midi: v.arp[string] ?? v.bass + 24, beats: 1.4, level: (i % 4 === 0 ? 0.6 : 0.48) * (chorus ? 0.5 : 0.85) }));
    }

    // The bass: eighths that never stop, and a walk into the next chord.
    if (rest) bass(v.bass, 0, 3.8, 0.72);
    else if (intro) {
      if (half) for (let e = 0; e < 8; e++) bass(v.bass, e / 2, 0.44, e === 0 ? 0.86 : 0.66);
    } else {
      const walks = !stop && (chorus || end || (secondVerse && odd));
      for (let e = 0; e < (stop ? 7 : 8); e++) {
        const midi = walks && e >= 6 ? (steps[e - 6] ?? v.bass) : chorus && odd && e === 5 ? v.bass + 12 : v.bass;
        bass(midi, e / 2, chorus ? 0.47 : 0.42, e === 0 ? 0.95 : e % 2 === 0 ? 0.82 : 0.68);
      }
    }

    if (secondVerse || lift || bridge || rest) v.pad.forEach((midi) => void out.push({ player: "pad", at: start, midi, beats: BEATS_TO_A_BAR }));
    if (lift) {
      for (let b = 0; b < (stop ? 3 : 4); b++) {
        keys(v.right, b, 0.45, 60 + 4 * bar);
        keys(v.right, b + 0.5, 0.4, 52 + 4 * bar);
      }
    } else if (chorus) {
      keys(v.high, 0, 1.4, 74);
      keys(v.high, 1.5, 0.9, 66);
      keys(v.high, 2.5, 1.4, 70);
      // The organ swells at full speed into the next round.
      out.push({ player: "organ", at: start, midis: v.organ, beats: 3.9, from: 0.5, level: end ? 0.8 : 0.52, ...(end ? { fast: true } : bar === 0 ? { fast: false } : {}) });
    } else if (bridge) {
      keys(v.high, 0, 2.4, 70);
      keys(v.high, 2.5, 1.4, 62);
    } else if (rest) {
      keys(v.right, 0, 3.8, 68);
      keys(v.high.slice(-1), 2.5, 1.2, 60);
    }

    if (intro) {
      for (let b = 0; b < 4; b++) {
        hit("hat-closed", b, 0.55);
        if (half) {
          hit("hat-closed", b + 0.5, 0.36);
          hit("kick", b, 0.72);
        }
      }
      if (end) for (const [at, velocity] of [[3, 0.6], [3.25, 0.5], [3.5, 0.8], [3.75, 0.9]] as const) hit("snare", at, velocity);
    } else if (rest) {
      hit("kick", 0, 0.66);
      if (half) for (let b = 0; b < 4; b++) hit("hat-closed", b, 0.38);
      if (end) for (const [at, velocity] of [[3, 0.35], [3.5, 0.55]] as const) hit("snare", at, velocity);
    } else if (lift) {
      // The low tom in eighths, a kick on every beat, and a snare that gets louder and louder.
      for (let e = 0; e < (stop ? 6 : 8); e++) {
        hit("tom-low", e / 2, (e % 2 === 0 ? 0.62 : 0.44) + 0.05 * bar);
        if (half) hit("snare", e / 2, (end ? 0.62 : 0.34) + 0.05 * e);
      }
      for (let b = 0; b < (stop ? 3 : 4); b++) hit("kick", b, 0.84);
      if (!half) hit("snare", 3, 0.85);
      if (bar === 0) hit("crash", 0, 0.6);
      if (stop) {
        hit("kick", 3, 1);
        hit("snare", 3, 0.95);
        hit("crash", 3, 0.7);
      }
    } else if (bridge) {
      // Half as fast, with the low tom under it: the snare is on the third beat alone.
      if (bar === 0) hit("crash", 0, 0.85);
      for (const at of odd ? [0, 1.5, 2.5] : [0, 0.5, 2.5]) hit("kick", at, at === 0 ? 1 : 0.8);
      const fill = secondBridge && end;
      hit("snare", 2, 1, 0.006);
      for (let b = 0; b < (fill ? 3 : 4); b++) hit("ride", b, b % 2 === 0 ? 0.7 : 0.55);
      for (const at of [1, 3.5]) if (!fill || at < 2.5) hit("tom-low", at, 0.5);
      if (fill) for (const [at, piece, velocity] of FILL) hit(piece, at, velocity);
    } else {
      // Eighths on the hat, the snare on two and four, and a kick that pushes past the third beat.
      const fill = end && (secondVerse || (chorus && before % 2 === 1));
      const until = fill ? 2.5 : 4;
      const hard = chorus ? 1 : 0.86;
      for (const at of chorus ? (odd ? [0, 0.5, 2, 2.5] : [0, 1.5, 2, 2.5]) : odd ? [0, 1.5, 2.5] : [0, 2, 2.5]) hit("kick", at, (at === 0 ? 1 : 0.86) * hard);
      for (const at of [1, 3]) if (at < until) hit("snare", at, hard, 0.006);
      if (odd) for (const at of [1.75, 3.75]) if (at < until) hit("snare", at, 0.16);
      for (let e = 0; e / 2 < until; e++) {
        if (chorus) hit(e % 2 === 0 ? "hat-open" : "hat-closed", e / 2, e % 2 === 0 ? 0.6 : 0.36);
        else if (e === 7 && odd) hit("hat-open", e / 2, 0.55);
        else hit("hat-closed", e / 2, (e % 2 === 0 ? 0.66 : 0.42) * hard);
      }
      if (bar === 0) hit("crash", 0, chorus ? 1 : 0.55);
      if (chorus && bar === 2 && bars > 3) hit("crash", 0, 0.7);
      if (fill) for (const [at, piece, velocity] of FILL) hit(piece, at, velocity);
      else if (end) for (const [at, velocity] of [[3.5, 0.6], [3.75, 0.8]] as const) hit("snare", at, velocity);
    }
  });
  return out.sort((a, b) => a.at - b.at);
}
