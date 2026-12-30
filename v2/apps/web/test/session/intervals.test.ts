import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent, Instrument, PitchClass } from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import { pairDiagram, pairsOf, pairWords } from "../../src/session/intervals";
import { must, sessionRig } from "./rig";

const STANDARD: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };
const DROP_D: Instrument = { ...STANDARD, tuning: [64, 59, 55, 50, 45, 38] };
const midi = (inst: Instrument, c: { string: number; fret: number }): number => {
  const r = noteAt(inst, c.string, c.fret);
  if (!r.ok) throw new Error(`no note at ${String(c.string)}/${String(c.fret)}`);
  return r.value;
};

describe("an interval from each string", () => {
  it("is that far up from the root, in a hand, in every key and in another tuning", () => {
    for (const inst of [STANDARD, DROP_D, { ...STANDARD, capo: 3 }]) {
      for (let root = 0; root < 12; root++) {
        for (let up = 0; up < 12; up++) {
          const pairs = pairsOf(inst, root as PitchClass, up);
          expect(pairs.length, `${String(root)} up ${String(up)}`).toBeGreaterThanOrEqual(4);
          for (const { root: low, note } of pairs) {
            expect(midi(inst, low) % 12).toBe(root);
            expect(midi(inst, note) - midi(inst, low)).toBe(up === 0 ? 12 : up);
            expect(Math.abs(note.fret - low.fret)).toBeLessThanOrEqual(4);
            expect(Math.min(note.fret, low.fret)).toBeGreaterThanOrEqual(0);
            const box = pairDiagram({ root: low, note }, 6, "", 1, 1);
            expect(box.dots.length + box.open.length).toBe(2);
            for (const d of box.dots) expect(d.row >= 1 && d.row <= box.rows).toBe(true);
          }
        }
      }
    }
  });

  it("has the shapes a guitarist knows, and says them in words", () => {
    const said = (up: number, i: number): string => pairWords(pairsOf(STANDARD, 9, up)[i] as Parameters<typeof pairWords>[0], up);
    expect(pairsOf(STANDARD, 9, 7).map((p) => [p.root.string, p.root.fret, p.note.string, p.note.fret])).toEqual([[6, 5, 5, 7], [5, 0, 4, 2], [4, 7, 3, 9], [3, 2, 2, 5], [2, 10, 1, 12]]);
    expect(said(7, 3)).toBe("7 frets up the same string, or 3 frets up on the next string.");
    expect(said(5, 0)).toBe("5 frets up the same string, or at the same fret on the next string.");
    expect(said(4, 0)).toBe("4 frets up the same string, or 1 fret back on the next string.");
    expect(said(1, 0)).toBe("1 fret up the same string.");
    expect(said(0, 0)).toBe("12 frets up the same string, or 2 frets up and two strings over.");
  });
});

describe("hearing an interval", () => {
  it("lights the root, the note and both as they sound, from string to string, and nothing after", async () => {
    const { session, sink, world } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "intervals", degrees: ["1", "5"] }));
    commands.auditionLens();
    expect(sink.handedOver().map((h) => (h.event as GuitarAudioEvent).midi).slice(0, 4)).toEqual([45, 52, 45, 52]);
    const lit = (): string => session.explore.getState().sounding.map((c) => `${String(c.string)}/${String(c.fret)}`).join(" ");
    expect(lit()).toBe("");
    const seen: string[] = [];
    for (let ms = 0; ms < 16_000; ms += 100) {
      world.advance(100);
      const now = `${String(session.explore.getState().intervals.at)}: ${lit()}`;
      if (now !== seen.at(-1)) seen.push(now);
    }
    expect(seen.slice(0, 6)).toEqual(["0: 6/5", "0: 5/7", "0: 6/5 5/7", "1: 5/0", "1: 4/2", "1: 5/0 4/2"]);
    expect(seen.at(-1)).toBe("4: ");
    expect(session.explore.getState().hearing).toBe(false);
  });
});
