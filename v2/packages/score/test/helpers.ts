import type { Bar, Beat, Instrument, Key, MasterBar, Note, Score, TimeSignature, Track } from "@gt/contracts";
import { TUNINGS } from "@gt/fretboard";
import { rng } from "@gt/testkit";

/** Ticks per whole note at 960 per quarter. */
export const WHOLE = 3840;
export const Q = 960;
export const E8 = 480;
export const S16 = 240;

export function instrument(capo = 0, tuning: number[] = TUNINGS.standard.tuning): Instrument {
  return { tuning: [...tuning], capo, frets: 24 };
}

export function pitch(inst: Instrument, string: number, fret: number): number {
  return (inst.tuning[string - 1] as number) + inst.capo + fret;
}

export function note(inst: Instrument, string: number, fret: number, extra: Partial<Note> = {}): Note {
  return {
    string,
    fret,
    midi: pitch(inst, string, fret),
    palmMute: false,
    letRing: false,
    dead: false,
    ghost: false,
    staccato: false,
    accent: 0,
    tap: false,
    ...extra,
  };
}

export function beat(tick: number, duration: number, notes: Note[] = [], extra: Partial<Beat> = {}): Beat {
  return { tick, duration, notes, rest: notes.length === 0, ...extra };
}

export function masterBar(timeSig: TimeSignature = [4, 4], extra: Partial<MasterBar> = {}): MasterBar {
  return { timeSig, tempoChanges: [], ...extra };
}

export function barTicks(timeSig: TimeSignature): number {
  return (timeSig[0] * WHOLE) / timeSig[1];
}

export function wholeRest(timeSig: TimeSignature = [4, 4]): Beat {
  return beat(0, barTicks(timeSig));
}

/** A one-track score; `bars[i]` is the list of voices of bar i. */
export function makeScore(
  bars: Beat[][][],
  opts: { inst?: Instrument; masterBars?: MasterBar[]; trackId?: string; isPercussion?: boolean } = {},
): Score {
  const inst = opts.inst ?? instrument();
  const masterBars = opts.masterBars ?? bars.map(() => masterBar());
  const first = masterBars[0];
  if (first && first.tempoChanges.length === 0) first.tempoChanges = [{ tick: 0, bpm: 120 }];
  const track: Track = {
    id: opts.trackId ?? "t1",
    name: "Guitar",
    instrument: inst,
    bars: bars.map((voices): Bar => ({ voices })),
    isPercussion: opts.isPercussion ?? false,
  };
  return { title: "test", tracks: [track], masterBars, source: { kind: "generated", generator: "events" } };
}

/** `n` bars of 4/4, each a single whole-bar rest in one voice. */
export function emptyScore(n: number, masterBars?: MasterBar[]): Score {
  const bars: Beat[][][] = [];
  for (let i = 0; i < n; i++) bars.push([[wholeRest()]]);
  return makeScore(bars, masterBars === undefined ? {} : { masterBars });
}

export function firstTrack(score: Score): Track {
  const t = score.tracks[0];
  if (!t) throw new Error("score has no track");
  return t;
}

/** Source bars in unrolled playback order. */
export function order(bars: { sourceBar: number }[]): number[] {
  return bars.map((b) => b.sourceBar);
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

export function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Keys whose tonic is the fewest-accidentals spelling. */
export const CANONICAL_KEYS: Key[] = [
  { tonic: { letter: "C", accidental: 0 }, mode: "ionian" },
  { tonic: { letter: "G", accidental: 0 }, mode: "ionian" },
  { tonic: { letter: "D", accidental: 0 }, mode: "ionian" },
  { tonic: { letter: "F", accidental: 0 }, mode: "ionian" },
  { tonic: { letter: "B", accidental: -1 }, mode: "ionian" },
  { tonic: { letter: "E", accidental: -1 }, mode: "ionian" },
  { tonic: { letter: "A", accidental: 0 }, mode: "aeolian" },
  { tonic: { letter: "E", accidental: 0 }, mode: "aeolian" },
  { tonic: { letter: "D", accidental: 0 }, mode: "aeolian" },
  { tonic: { letter: "G", accidental: 0 }, mode: "aeolian" },
  { tonic: { letter: "C", accidental: 0 }, mode: "aeolian" },
];

/**
 * A small valid random score: standard tuning, optional capo, 1 to 4 bars in
 * 4/4, 3/4 or 6/8, one voice, frets 5 to 15 so a transposition of up to 6
 * semitones either way stays on the neck. Some bars start with a note tied
 * from the previous bar.
 */
export function randomScore(seed: number): Score {
  const r = rng(seed);
  const inst = instrument(r.int(0, 3));
  const nBars = r.int(1, 4);
  const sigs: TimeSignature[] = [
    [4, 4],
    [3, 4],
    [6, 8],
  ];
  const sig = r.pick(sigs);
  const len = barTicks(sig);
  const key = r.int(0, 2) === 0 ? r.pick(CANONICAL_KEYS) : undefined;
  const masterBars: MasterBar[] = [];
  const bars: Beat[][][] = [];
  for (let b = 0; b < nBars; b++) {
    const beats: Beat[] = [];
    let t = 0;
    while (t < len) {
      const remaining = len - t;
      const choices = [S16, E8, Q, 2 * Q].filter((d) => d <= remaining);
      const d = r.pick(choices);
      const count = r.int(0, 3);
      const strings = new Set<number>();
      while (strings.size < count) strings.add(r.int(1, 6));
      const notes = [...strings].map((s) => note(inst, s, r.int(5, 15)));
      beats.push(beat(t, d, notes));
      t += d;
    }
    // Tie the first note of the bar from a note in the previous bar when possible.
    if (b > 0) {
      const prevBeats = (bars[b - 1] as Beat[][])[0] as Beat[];
      const first = beats[0] as Beat;
      const candidates = prevBeats
        .map((pb, bi) => ({ pb, bi }))
        .filter(({ pb }) => pb.notes.length > 0 && pb.tick + pb.duration === len);
      const origin = candidates[candidates.length - 1];
      if (origin && r.int(0, 1) === 1) {
        const on = origin.pb.notes[0] as Note;
        first.notes = [note(inst, on.string, on.fret, { tieFrom: { bar: b - 1, voice: 0, beat: origin.bi, string: on.string } })];
        first.rest = false;
      }
    }
    bars.push([beats]);
    masterBars.push(masterBar(sig, b === 0 && key ? { key } : {}));
  }
  const score = makeScore(bars, { inst, masterBars });
  if (key) {
    const first = beatAt(score, 0, 0, 0);
    first.chord = { root: key.tonic, quality: key.mode === "aeolian" ? "m" : "maj" };
  }
  return score;
}

export function beatAt(score: Score, bar: number, voice: number, index: number): Beat {
  const b = firstTrack(score).bars[bar]?.voices[voice]?.[index];
  if (!b) throw new Error(`no beat ${bar}/${voice}/${index}`);
  return b;
}
