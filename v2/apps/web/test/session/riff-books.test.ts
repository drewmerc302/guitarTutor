import type { NoteName } from "@gt/contracts";
import { pc } from "@gt/theory";
import { describe, expect, it } from "vitest";
import { EXERCISES, ROWS, rowOf } from "../../src/session/exerciseBook";
import { FIRST_SOLO, LICK_BEATS, LICK_LEVELS, LICKS, lickById, lickNotes, placesFor } from "../../src/session/lickBook";
import { rootRow } from "../../src/session/music";
import { bendOf, guitarFor, inSwing, layOut, riffTab, swung, unswung, type RiffNote } from "../../src/session/riff";

const A: NoteName = { letter: "A", accidental: 0 };
const TONICS = rootRow(A, true).map(({ note }) => note);
const STANDARD = [64, 59, 55, 50, 45, 40];
const guitar = guitarFor({ tuning: STANDARD, capo: 0, frets: 22 } as Parameters<typeof guitarFor>[0]).guitar;
/** What one hand can hold without moving, and how far it goes with a slide. */
const REACH = 5;

/** What is wrong with a piece as it lies on the neck. */
function wrong(notes: readonly RiffNote[], beats: number): string[] {
  return notes.flatMap((n, i) => {
    const where = `note ${String(i + 1)}`;
    const before = notes.slice(0, i).reverse().find((m) => m.string === n.string);
    return [
      ...(n.fret < 1 || n.fret > 19 || !Number.isInteger(n.fret) ? [`${where} is on fret ${String(n.fret)}`] : []),
      ...(n.string < 1 || n.string > 6 ? [`${where} is on string ${String(n.string)}`] : []),
      ...(n.midi !== (STANDARD[n.string - 1] ?? 0) + n.fret ? [`${where} does not sound as it is fretted`] : []),
      ...(n.at + n.beats > beats + 1e-6 ? [`${where} is longer than the piece`] : []),
      // A hammer-on goes up and a pull-off down, on the same string.
      ...(n.how === "h" && (before === undefined || before.fret >= n.fret) ? [`${where} has nothing to hammer from`] : []),
      ...(n.how === "p" && (before === undefined || before.fret <= n.fret) ? [`${where} has nothing to pull off from`] : []),
      // The thick strings do not bend far enough.
      ...(bendOf(n.how) > 0 && n.string > 4 ? [`${where} bends a thick string`] : []),
    ];
  });
}

describe("the licks", () => {
  it("are eight of each level, each with a name of its own", () => {
    for (const level of LICK_LEVELS) expect(LICKS.filter((l) => l.level === level)).toHaveLength(8);
    expect(new Set(LICKS.map((l) => l.id)).size).toBe(24);
    expect(new Set(LICKS.map((l) => l.name)).size).toBe(24);
    for (const id of FIRST_SOLO) if (id !== null) expect(lickById(id)).toBeDefined();
  });

  it("can be played in every key and every place, with the same notes in each", () => {
    for (const lick of LICKS)
      for (const tonic of TONICS) {
        const home = lickNotes(guitar, lick, tonic, 1);
        for (const place of placesFor(lick)) {
          const notes = lickNotes(guitar, lick, tonic, place);
          expect(wrong(notes, LICK_BEATS), `${lick.name}, ${tonic.letter}, place ${String(place)}`).toEqual([]);
          expect(Math.max(...notes.map((n) => n.fret)) - Math.min(...notes.map((n) => n.fret)), lick.name).toBeLessThanOrEqual(REACH);
          const apart = new Set(notes.map((n, i) => n.midi - (home[i]?.midi ?? 0)));
          expect(apart.size, lick.name).toBe(1);
          expect([...apart][0]! % 12 === 0, lick.name).toBe(true);
        }
      }
  });

  it("end on the root, but for the ones that end on a question", () => {
    const root = (id: string): number => {
      const last = lickNotes(guitar, lickById(id)!, A, 1).at(-1)!;
      return (last.midi + bendOf(last.how) - pc(A)) % 12;
    };
    const open = LICKS.filter((l) => root(l.id) !== 0).map((l) => l.id);
    expect(open).toEqual(["bend-and-let-go", "climb-in-threes"]);
  });
});

describe("the exercises", () => {
  it("can be played from every fret the hand can start at", () => {
    for (const e of EXERCISES)
      for (const from of [1, 3, 5, 7, 9]) expect(wrong(layOut(guitar, e.notes, (string, fret) => ({ string, fret: fret + from })), e.bars * 4), `${e.name} from fret ${String(from)}`).toEqual([]);
  });

  it("are on all six strings, but for the bends", () => {
    for (const e of EXERCISES) if (e.kind !== "Bends") expect(new Set(e.notes.map((n) => n[2])).size, e.name).toBe(6);
  });

  it("have a finger for every note, and a goal that is faster than the start", () => {
    for (const e of EXERCISES) {
      expect(e.goal, e.name).toBeGreaterThan(e.bpm);
      for (const n of layOut(guitar, e.notes, (string, fret) => ({ string, fret: fret + 5 }))) expect([1, 2, 3, 4], e.name).toContain(n.finger);
    }
  });

  it("make rows of one of each kind, and each exercise is in one of them", () => {
    const rows = Array.from({ length: ROWS }, (_, i) => rowOf(i));
    for (const row of rows) expect(new Set(row.map((e) => e.kind)).size).toBe(5);
    expect(new Set(rows.flat().map((e) => e.id)).size).toBe(EXERCISES.length);
  });
});

describe("a short piece", () => {
  it("is written on a tab with every note in its bar, and the sign of how it is played", () => {
    const notes = lickNotes(guitar, lickById("bend-and-fall")!, A, 1);
    const tab = riffTab(notes, 6, 2);
    expect(tab.bars).toHaveLength(2);
    expect(tab.bars.flatMap((b) => b.columns.flatMap((c) => c.frets.map((f) => f.text)))).toEqual(notes.map((n) => String(n.fret)));
    expect(tab.glyphs.map((g) => g.kind)).toEqual(["bend", "slur", "vibrato"]);
  });

  it("swings the second half of a beat and nothing else, and finds its way back", () => {
    expect([0, 0.5, 1, 1.5, 2].map(swung).map((x) => Number(x.toFixed(3)))).toEqual([0, 0.667, 1, 1.667, 2]);
    for (let at = 0; at < 8; at += 0.25) expect(unswung(swung(at))).toBeCloseTo(at, 6);
    // Three to a beat are heard as they are written.
    expect(unswung(1 + 1 / 3, [{ at: 1 }, { at: 1 + 1 / 3 }])).toBeCloseTo(1 + 1 / 3, 6);
    const notes = inSwing([{ at: 0.5, beats: 0.5 }]);
    expect(notes[0]!.at + notes[0]!.beats).toBeCloseTo(1, 6);
  });

  it("is shown on a guitar in standard tuning where the own one has other strings", () => {
    const lowered = guitarFor({ tuning: [62, 57, 53, 48, 43, 38], capo: 0, frets: 22 } as Parameters<typeof guitarFor>[0]);
    expect(lowered.own).toBe(true);
    const dropped = guitarFor({ tuning: [64, 59, 55, 50, 45, 38], capo: 0, frets: 22 } as Parameters<typeof guitarFor>[0]);
    expect(dropped.own).toBe(false);
    expect(dropped.guitar.tuning).toEqual(STANDARD);
  });
});
