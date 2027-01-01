/**
 * The solos of the Jam page: short phrases for the guitar of the band, and the rounds in which it plays one and leaves
 * the same bars to the player. A phrase is written as a rhythm and the way it moves through the scale, and begins each
 * bar on the note that the neck says to land on: so it is right over any chords, and played where the hand is. Pure.
 */

import type { Instrument } from "@gt/contracts";
import { BEATS_TO_A_BAR } from "./jamBallad";
import { LEAN } from "./jamFunk";
import { SECOND } from "./jamShuffle";
import { chordIn, pitchAt, type JamBox, type JamChord } from "./jamSong";
import type { JamLand, JamSpot, JamStyle, JamWho } from "./types";

/** A round of a trade: whose turn it is, in parts of the same length, and the round of the song that the band plays under it. */
export interface TradeRound {
  name: string;
  turns: readonly JamWho[];
  as: number;
}

const both = (listen: number, you: number): TradeRound[] => [
  { name: "Listen", turns: ["band"], as: listen },
  { name: "You", turns: ["you"], as: you },
];
/** Four turns each: over the verse, the chorus, the bridge and the chorus again. In a blues they are of four bars, and what one plays over the other has the next time round. */
export const TRADES: Readonly<Record<JamStyle, readonly TradeRound[]>> = {
  ballad: [...both(1, 2), ...both(4, 5), ...both(6, 7), ...both(4, 5)],
  rock: [...both(1, 2), ...both(4, 5), ...both(6, 7), ...both(10, 11)],
  shuffle: [
    { name: "Trade", turns: ["band", "you", "band"], as: 1 },
    { name: "Trade", turns: ["you", "band", "you"], as: 1 },
    { name: "Bridge", turns: ["band", "you"], as: 3 },
    { name: "Trade", turns: ["band", "you", "band"], as: 2 },
    { name: "Trade", turns: ["you", "band", "you"], as: 5 },
  ],
  funk: [...both(1, 2), ...both(4, 5), ...both(6, 7), ...both(10, 11)],
};

/** The note to land on over the chord of the bar. */
const LAND = "land";
/** Where in the bar, how many beats, and the way there: so many steps of the scale from the note before, or a landing. `slid` comes from two frets below. */
type Step = readonly [at: number, beats: number, way: number | typeof LAND, how?: "slid"];
type Phrase = readonly [readonly Step[], readonly Step[], readonly Step[], readonly Step[]];

const S = SECOND;
const T = 1 / 3;

/** Four to a style; the third is for the bridge in all but the blues. */
const PHRASES: Readonly<Record<JamStyle, readonly Phrase[]>> = {
  ballad: [
    [
      [[0, 1.4, LAND, "slid"], [1.5, 0.45, 1], [2, 0.45, 1], [2.5, 1.4, -1]],
      [[0, 1.4, LAND], [1.5, 0.45, -1], [2, 0.45, -1], [2.5, 1.4, 1]],
      [[0, 0.7, LAND], [0.75, 0.22, 1], [1, 0.45, 1], [1.5, 0.45, 1], [2, 1.4, -1], [3.5, 0.45, -1]],
      [[0, 2.8, LAND, "slid"]],
    ],
    [
      [[0.5, 0.45, LAND], [1, 0.45, 1], [1.5, 0.45, 1], [2, 1.8, 1, "slid"]],
      [[0, 0.9, LAND], [1, 0.45, -1], [1.5, 0.45, -1], [2, 1.8, 1]],
      [[0, 0.45, LAND], [0.5, 0.22, 1], [0.75, 0.22, 1], [1, 0.22, -1], [1.25, 0.22, 2], [1.5, 0.45, -1], [2, 1.4, -1], [3.5, 0.45, -1]],
      [[0, 0.45, LAND], [0.5, 0.45, 1], [1, 2, LAND, "slid"]],
    ],
    [
      [[0, 2.4, LAND, "slid"], [2.5, 0.45, 1], [3, 0.9, 1]],
      [[0, 2.4, LAND], [2.5, 0.45, -1], [3, 0.9, -1]],
      [[0, 0.9, LAND], [1, 0.45, 1], [1.5, 0.45, 1], [2, 0.45, 1], [2.5, 1.4, -1]],
      [[0, 2.8, LAND]],
    ],
    [
      [[0, 0.22, LAND], [0.25, 0.22, 1], [0.5, 0.45, 1], [1, 0.45, -1], [1.5, 1.4, 1, "slid"], [3, 0.45, -1], [3.5, 0.45, -1]],
      [[0, 0.45, LAND], [0.5, 0.45, 1], [1, 0.9, 1], [2, 0.22, -1], [2.25, 0.22, -1], [2.5, 1.4, -1]],
      [[0, 0.45, LAND], [0.5, 0.45, 2], [1, 0.45, -1], [1.5, 0.45, 2], [2, 0.45, -1], [2.5, 0.45, -1], [3, 0.9, -1]],
      [[0, 2.8, LAND, "slid"]],
    ],
  ],
  rock: [
    [
      [[0, 0.45, LAND], [0.5, 0.45, 0], [1, 0.45, 1], [1.5, 0.9, 1, "slid"], [2.5, 0.45, -1], [3, 0.9, -1]],
      [[0, 0.45, LAND], [0.5, 0.45, 0], [1, 0.45, -1], [1.5, 0.9, 1], [2.5, 1.4, 1]],
      [[0, 0.45, LAND], [0.5, 0.45, 1], [1, 0.45, 1], [1.5, 0.45, -1], [2, 0.45, 1], [2.5, 0.45, 1], [3, 0.9, -1]],
      [[0, 0.9, LAND], [1, 1.9, 0, "slid"]],
    ],
    [
      [[0, 1.4, LAND, "slid"], [1.5, 0.45, -1], [2, 0.45, -1], [2.5, 0.45, 1], [3, 0.9, 1]],
      [[0, 1.4, LAND], [1.5, 0.45, 1], [2, 0.45, 1], [2.5, 1.4, 1]],
      [[0, 0.22, LAND], [0.25, 0.22, 1], [0.5, 0.22, 1], [0.75, 0.22, -1], [1, 0.22, 1], [1.25, 0.22, 1], [1.5, 0.45, -1], [2, 0.45, -1], [2.5, 0.45, -1], [3, 0.9, 1]],
      [[0, 2.4, LAND, "slid"]],
    ],
    [
      [[0, 1.9, LAND], [2, 0.9, 1], [3, 0.9, 1]],
      [[0, 1.9, LAND, "slid"], [2, 0.9, -1], [3, 0.9, -1]],
      [[0, 0.9, LAND], [1, 0.45, 1], [1.5, 0.45, 1], [2, 0.9, 1, "slid"], [3, 0.9, -1]],
      [[0, 2.8, LAND]],
    ],
    [
      [[0, 0.45, LAND], [0.5, 0.45, 2], [1, 0.45, -1], [1.5, 0.45, 2], [2, 1.4, -1, "slid"]],
      [[0, 0.45, LAND], [0.5, 0.45, -2], [1, 0.45, 1], [1.5, 0.45, -2], [2, 1.4, 1]],
      [[0, 0.22, LAND], [0.25, 0.22, 0], [0.5, 0.45, 1], [1, 0.45, 1], [1.5, 0.45, 1], [2, 0.45, -1], [2.5, 0.45, -1], [3, 0.9, -1]],
      [[0, 0.9, LAND], [1, 1.9, 0, "slid"]],
    ],
  ],
  shuffle: [
    [
      [[0, 0.6, LAND, "slid"], [S, 0.3, 1], [1, 0.6, 1], [1 + S, 1, -1], [3, 0.6, -1], [3 + S, 0.3, -1]],
      [[0, 0.9, LAND], [1 + S, 0.3, 1], [2, 1.4, 1, "slid"]],
      [[0, 0.3, LAND], [T, 0.3, 1], [2 * T, 0.3, 1], [1, 0.6, -1], [1 + S, 0.3, 1], [2, 0.6, -1], [2 + S, 1, -1]],
      [[0, 0.6, LAND], [S, 0.3, 0], [1, 1.6, 0]],
    ],
    [
      [[S, 0.3, LAND], [1, 0.6, 1], [1 + S, 0.3, 1], [2, 1.4, 0, "slid"]],
      [[0, 0.6, LAND], [S, 0.3, -1], [1, 0.6, -1], [1 + S, 1, 1]],
      [[0, 0.6, LAND], [S, 0.3, 1], [1, 0.3, 1], [1 + T, 0.3, -1], [1 + 2 * T, 0.3, -1], [2, 0.6, 1], [2 + S, 1, -1]],
      [[0, 1.9, LAND, "slid"]],
    ],
    [
      [[0, 1.6, LAND], [1 + S, 0.3, 1], [2, 0.6, 1], [2 + S, 1, 1, "slid"]],
      [[0, 0.6, LAND], [S, 0.3, -1], [1, 0.6, -1], [1 + S, 0.3, -1], [2, 1.4, 1]],
      [[0, 0.3, LAND], [T, 0.3, 0], [2 * T, 0.3, 0], [1, 0.6, 1], [1 + S, 1.2, 1, "slid"], [3, 0.6, -1]],
      [[0, 0.6, LAND], [S, 1.2, 0, "slid"]],
    ],
    [
      [[0, 0.3, LAND], [T, 0.3, 1], [2 * T, 0.3, 2], [1, 0.6, -1], [1 + S, 0.3, -1], [2, 0.6, -1], [2 + S, 1, 1]],
      [[1, 0.6, LAND], [1 + S, 0.3, 1], [2, 1.6, 1, "slid"]],
      [[0, 0.6, LAND], [S, 0.3, 2], [1, 0.6, -1], [1 + S, 0.3, -1], [2, 0.6, -1], [2 + S, 0.3, -1], [3, 0.6, 1]],
      [[0, 2.4, LAND, "slid"]],
    ],
  ],
  funk: [
    [
      [[0, 0.2, LAND], [0.5, 0.2, 0], [0.75, 0.4, 1], [1.5, 0.2, 1], [1.75, 0.7, -1], [3, 0.2, -1], [3.5, 0.2, 1]],
      [[0, 0.4, LAND], [0.75, 0.2, 1], [1, 0.2, -1], [1.5, 1.3, 1, "slid"]],
      [[0, 0.2, LAND], [0.25, 0.2, 1], [0.5, 0.2, 1], [1, 0.2, -1], [1.25, 0.2, 1], [1.5, 0.4, 1], [2.5, 0.2, -1], [2.75, 0.2, -1], [3, 0.7, -1]],
      [[0, 0.2, LAND], [0.5, 0.2, 0], [0.75, 1.5, 0, "slid"]],
    ],
    [
      [[0.5, 0.2, LAND], [0.75, 0.2, 0], [1, 0.4, 1], [1.75, 0.2, 1], [2, 0.9, 1, "slid"], [3.5, 0.2, -1]],
      [[0, 0.4, LAND], [0.5, 0.2, -1], [0.75, 0.2, -1], [1.5, 0.2, 1], [1.75, 0.9, 1]],
      [[0, 0.2, LAND], [0.5, 0.2, 2], [0.75, 0.2, -1], [1.25, 0.2, 2], [1.5, 0.2, -1], [2, 0.2, -1], [2.5, 0.9, 1]],
      [[0, 0.4, LAND], [0.75, 0.2, 0], [1, 1.4, 0]],
    ],
    [
      [[0, 1.4, LAND, "slid"], [1.75, 0.2, 1], [2, 0.4, 1], [2.75, 0.9, -1]],
      [[0, 1.4, LAND], [1.75, 0.2, -1], [2, 0.4, -1], [2.75, 0.9, 1]],
      [[0, 0.2, LAND], [0.25, 0.2, 1], [0.75, 0.2, 1], [1, 0.4, 1], [1.75, 0.2, -1], [2, 0.2, -1], [2.5, 0.9, -1]],
      [[0, 2.2, LAND, "slid"]],
    ],
    [
      [[0, 0.2, LAND], [0.25, 0.2, 0], [0.75, 0.2, 1], [1, 0.2, 0], [1.5, 0.4, 1], [2.25, 0.2, 1], [2.5, 0.9, -1, "slid"]],
      [[0, 0.2, LAND], [0.25, 0.2, 0], [0.75, 0.2, -1], [1, 0.2, 0], [1.5, 0.4, 1], [2.25, 0.2, 1], [2.5, 0.9, 1]],
      [[0, 0.2, LAND], [0.25, 0.2, 1], [0.5, 0.2, 1], [0.75, 0.2, 1], [1, 0.2, -1], [1.25, 0.2, -1], [1.5, 0.2, 1], [2, 0.9, 1, "slid"]],
      [[0, 0.4, LAND], [0.5, 0.2, 0], [0.75, 1.6, 0]],
    ],
  ],
};

/** The parts of a box a phrase stays in: it begins two thirds of the way up, and leaves the lowest notes to the band. */
const BEGINS = 0.65;
const LOWEST = 3;
/** The furthest it goes for a landing, in half steps: where a box has the wanted note only further away it takes the root, or another note of the chord. */
const LEAP = 9;

export interface SoloNote extends JamSpot {
  /** In beats from the start of the turn. */
  at: number;
  beats: number;
  midi: number;
  slid: boolean;
  /** The first note of a bar: a landing. */
  lands: boolean;
}

/** A phrase over some bars, a chord each, in a box of the scale. With fewer bars than four it goes from the one before the last of them to its own last bar. */
export function soloOf(style: JamStyle, phrase: number, inst: Instrument, box: JamBox, chords: readonly JamChord[], land: JamLand): SoloNote[] {
  const phrases = PHRASES[style];
  const written = phrases[phrase % phrases.length];
  interface Place extends JamSpot {
    midi: number;
  }
  const place = ({ string, fret }: JamSpot): Place[] => {
    const midi = pitchAt(inst, string, fret);
    return midi === undefined ? [] : [{ string, fret, midi }];
  };
  const scale = box.notes.flatMap(place).sort((a, b) => a.midi - b.midi).filter((n, i, all) => n.midi !== all[i - 1]?.midi);
  const first = scale[Math.floor(scale.length * BEGINS)];
  const lowest = Math.min(LOWEST, scale.length - 1);
  if (written === undefined || first === undefined) return [];

  /** The nearest place to land on over a chord, as the page is asked to show it. */
  const landing = (chord: JamChord, from: Place): Place => {
    const found = chordIn(inst, chord, box).flatMap((n) => place(n).map((p) => ({ ...p, step: n.tone.step })));
    const high = found.filter((n) => n.midi >= (scale[lowest]?.midi ?? 0));
    const all = high.length > 0 ? high : found;
    const near = all.filter((n) => Math.abs(n.midi - from.midi) <= LEAP);
    const wanted = near.filter((n) => (land === "closest" ? !n.step.endsWith("7") : n.step.endsWith(land === "third" ? "3" : "R")));
    const roots = near.filter((n) => n.step === "R");
    const best = [...([wanted, roots, near].find((some) => some.length > 0) ?? all)].sort((a, b) => Math.abs(a.midi - from.midi) - Math.abs(b.midi - from.midi) || a.midi - b.midi)[0];
    return best === undefined ? from : { string: best.string, fret: best.fret, midi: best.midi };
  };
  /** So many steps of the scale on; where the box ends it turns round. */
  const go = (from: Place, steps: number): Place => {
    if (steps === 0) return from;
    const up = scale.findIndex((n) => n.midi >= from.midi);
    const at = up < 0 ? scale.length : up;
    const on = scale[at]?.midi === from.midi;
    const to = (by: number): number => at + by - (!on && by > 0 ? 1 : 0);
    const inside = (i: number): boolean => i >= lowest && i < scale.length;
    return scale[inside(to(steps)) ? to(steps) : to(-steps)] ?? from;
  };

  const out: SoloNote[] = [];
  let last = first;
  chords.forEach((chord, bar) => {
    const steps = written[bar === chords.length - 1 ? 3 : Math.min(bar, 2)] ?? [];
    steps.forEach(([at, beats, way, how], i) => {
      last = way === LAND ? landing(chord, last) : go(last, way);
      const late = style === "funk" && (at * 4) % 2 === 1 ? LEAN : 0;
      out.push({ ...last, at: bar * BEATS_TO_A_BAR + at + late, beats, slid: how === "slid", lands: i === 0 });
    });
  });
  return out;
}
