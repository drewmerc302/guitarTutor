import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import { chordPcs, parseChord } from "@gt/theory";
import type { ArpeggioQualityId, ArpeggioShape, CagedShape, Instrument, NoteName } from "@gt/contracts";
import { TUNINGS } from "../../src/instrument/index.js";
import { arpeggioShapes } from "../../src/arpeggios/index.js";

const STD: Instrument = { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };
const DROP_D: Instrument = { tuning: [...TUNINGS["drop-d"].tuning], capo: 0, frets: 24 };

function root(text: string): NoteName {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`parseChord(${text}) failed: ${r.reason}`);
  return r.value.root;
}
function shapes(inst: Instrument, r: NoteName, q: ArpeggioQualityId): ArpeggioShape[] {
  const res = arpeggioShapes(inst, r, q);
  if (!res.ok) throw new Error(`arpeggioShapes failed: ${res.reason}`);
  return res.value;
}
const QUALITIES: ArpeggioQualityId[] = ["maj", "m", "maj7", "m7", "7", "dim", "aug", "m7b5", "dim7"];
const FORMS: CagedShape[] = ["C", "A", "G", "E", "D"];
const ROOT_NAMES = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

describe("arpeggios", () => {
  test("NK-AR-1 D major, C form: notes are within frets 2 to 5 and start on string 5 fret 5", () => {
    const shape = shapes(STD, root("D"), "maj").find((s) => s.form === "C");
    expect(shape).toBeDefined();
    const notes = (shape as ArpeggioShape).notes;
    for (const n of notes) {
      expect(n.fret).toBeGreaterThanOrEqual(2);
      expect(n.fret).toBeLessThanOrEqual(5);
    }
    expect(notes[0]).toMatchObject({ string: 5, fret: 5, degree: "1" });
  });

  test("D major C form starts at the lowest root: the F# and A below it on string 6 are dropped", () => {
    const shape = shapes(STD, root("D"), "maj").find((s) => s.form === "C") as ArpeggioShape;
    expect(shape.notes.some((n) => n.string === 6)).toBe(false);
    expect(shape.notes[0]).toMatchObject({ string: 5, fret: 5, degree: "1" });
  });

  test("NK-AR-2 every generated note is a chord tone of its quality at every root (property)", () => {
    const names = ROOT_NAMES.map(root);
    fc.assert(
      fc.property(
        fc.constantFrom(...names),
        fc.constantFrom(...QUALITIES),
        fc.constantFrom(STD, DROP_D),
        (r, quality, inst) => {
          const pcs = chordPcs({ root: r, quality });
          for (const shape of shapes(inst, r, quality)) {
            expect(shape.notes.length).toBeGreaterThan(0);
            const perString = new Map<number, number>();
            let lastMidi = -1;
            for (const n of shape.notes) {
              const midi = (inst.tuning[n.string - 1] as number) + n.fret;
              expect(pcs).toContain(midi % 12);
              expect(midi).toBeGreaterThanOrEqual(lastMidi);
              lastMidi = midi;
              perString.set(n.string, (perString.get(n.string) ?? 0) + 1);
              expect([0, 1, 2, 3, 4]).toContain(n.finger);
              expect(n.finger === 0).toBe(n.fret === 0);
            }
            for (const count of perString.values()) expect(count).toBeLessThanOrEqual(2);
          }
        },
      ),
      fcParams,
    );
  });

  test("NK-AR-3 9 qualities x 5 forms exist (major, minor, maj7, m7, 7, dim, aug, m7b5, dim7)", () => {
    for (const name of ROOT_NAMES) {
      for (const quality of QUALITIES) {
        const list = shapes(STD, root(name), quality);
        expect(list.map((s) => s.form).sort(), `${name} ${quality}`).toEqual([...FORMS].sort());
      }
    }
  });
});
