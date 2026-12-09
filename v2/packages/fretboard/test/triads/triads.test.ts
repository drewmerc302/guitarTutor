import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import { chordPcs, parseChord } from "@gt/theory";
import type { ChordSymbol, Instrument, NoteName, StringSet, TriadInversion, TriadQualityId, TriadVoicing } from "@gt/contracts";
import { TUNINGS, noteAt } from "../../src/instrument/index.js";
import { cagedShapeForTriad, nearestTriad, triadPath, triadVoicings } from "../../src/triads/index.js";

const STD: Instrument = { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`parseChord(${text}) failed: ${r.reason}`);
  return r.value;
}
function root(text: string): NoteName {
  return chord(text).root;
}
function grips(inst: Instrument, r: NoteName, q: TriadQualityId, set: StringSet, maxFret: number): TriadVoicing[] {
  const res = triadVoicings(inst, r, q, set, maxFret);
  if (!res.ok) throw new Error(`triadVoicings failed: ${res.reason}`);
  return res.value;
}
const fretsOf = (v: TriadVoicing): number[] => v.notes.map((n) => n.fret);
const SETS: StringSet[] = [
  [6, 5, 4],
  [5, 4, 3],
  [4, 3, 2],
  [3, 2, 1],
];
const ROOT_NAMES = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];
const QUALITIES: TriadQualityId[] = ["maj", "m", "dim", "aug", "sus2", "sus4"];

describe("triads", () => {
  test("NK-TR-1 C major on strings 3-2-1: root position frets 5,5,3; first inversion 9,8,8; second inversion 0,1,0", () => {
    const all = grips(STD, root("C"), "maj", [3, 2, 1], 15);
    const find = (inv: TriadInversion, frets: number[]): TriadVoicing | undefined =>
      all.find((v) => v.inversion === inv && fretsOf(v).join() === frets.join());
    expect(find(0, [5, 5, 3])).toBeDefined();
    expect(find(1, [9, 8, 8])).toBeDefined();
    expect(find(2, [0, 1, 0])).toBeDefined();
    const rootPos = find(0, [5, 5, 3]) as TriadVoicing;
    expect(rootPos.stringSet).toEqual([3, 2, 1]);
    expect(rootPos.notes.map((n) => n.string)).toEqual([3, 2, 1]);
    expect(rootPos.notes.map((n) => n.role)).toEqual(["root", "third", "fifth"]);
    expect(rootPos.notes.map((n) => n.midi)).toEqual([60, 64, 67]);
  });

  test("NK-TR-2 every triad voicing has three distinct chord tones and a span of at most 4 (property)", () => {
    const names = ROOT_NAMES.map(root);
    fc.assert(
      fc.property(
        fc.constantFrom(...names),
        fc.constantFrom(...QUALITIES),
        fc.constantFrom(...SETS),
        fc.integer({ min: 4, max: 24 }),
        (r, quality, set, maxFret) => {
          const res = triadVoicings(STD, r, quality, set, maxFret);
          if (!res.ok) return; // a typed failure has no voicings to check
          const pcs = chordPcs({ root: r, quality });
          for (const v of res.value) {
            const tonePcs = v.notes.map((n) => n.midi % 12);
            expect(new Set(tonePcs).size).toBe(3);
            for (const p of tonePcs) expect(pcs).toContain(p);
            const frets = fretsOf(v);
            expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(4);
            expect(Math.max(...frets)).toBeLessThanOrEqual(maxFret);
            expect(Math.min(...frets)).toBeGreaterThanOrEqual(0);
            for (let i = 0; i < 3; i++) {
              const n = v.notes[i]!;
              const m = noteAt(STD, n.string, n.fret);
              expect(m.ok && m.value).toBe(n.midi);
              expect(n.string).toBe(set[i]);
            }
            expect(v.notes[0].midi).toBeLessThan(v.notes[1].midi);
            expect(v.notes[1].midi).toBeLessThan(v.notes[2].midi);
          }
        },
      ),
      fcParams,
    );
  });

  test("NK-TR-3 four string sets x three inversions exist for every major and minor triad within 15 frets", () => {
    for (const name of ROOT_NAMES) {
      for (const quality of ["maj", "m"] as const) {
        for (const set of SETS) {
          const all = grips(STD, root(name), quality, set, 15);
          for (const inv of [0, 1, 2] as const) {
            expect(all.some((v) => v.inversion === inv), `${name} ${quality} ${set.join("-")} inversion ${inv}`).toBe(true);
          }
        }
      }
    }
  });

  test("NK-TR-4 nearestTriad from C root position (5,5,3) to F major on the same set returns the grip with the smallest movement (5,6,5)", () => {
    const prev = grips(STD, root("C"), "maj", [3, 2, 1], 15).find((v) => v.inversion === 0 && fretsOf(v).join() === "5,5,3");
    expect(prev).toBeDefined();
    const res = nearestTriad(prev as TriadVoicing, root("F"), "maj", [[3, 2, 1]]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fretsOf(res.value)).toEqual([5, 6, 5]);
    expect(res.value.stringSet).toEqual([3, 2, 1]);
    expect(res.value.quality).toBe("maj");
  });

  test("NK-TR-5 triadPath([C, G, Am, F]) never moves more than 4 frets between consecutive grips", () => {
    const res = triadPath([chord("C"), chord("G"), chord("Am"), chord("F")], {});
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toHaveLength(4);
    for (let i = 1; i < res.value.length; i++) {
      const a = fretsOf(res.value[i - 1]!);
      const b = fretsOf(res.value[i]!);
      for (let v = 0; v < 3; v++) expect(Math.abs(a[v]! - b[v]!)).toBeLessThanOrEqual(4);
    }
  });

  test("cagedShapeForTriad maps C major on strings 3-2-1: 5,5,3 -> A, 9,8,8 -> E, 0,1,0 -> C", () => {
    const all = grips(STD, root("C"), "maj", [3, 2, 1], 15);
    const shapeOf = (frets: number[]): unknown => {
      const v = all.find((g) => fretsOf(g).join() === frets.join()) as TriadVoicing;
      const res = cagedShapeForTriad(v, STD);
      return res.ok ? res.value : res.reason;
    };
    expect(shapeOf([5, 5, 3])).toBe("A");
    expect(shapeOf([9, 8, 8])).toBe("E");
    expect(shapeOf([0, 1, 0])).toBe("C");
  });

  test("cagedShapeForTriad falls back to the nearest window centre when no window holds the whole grip", () => {
    const base = grips(STD, root("C"), "maj", [3, 2, 1], 15)[0] as TriadVoicing;
    // Frets 3..13 straddle every window: no single window holds both ends.
    const wide: TriadVoicing = {
      ...base,
      notes: [
        { ...base.notes[0], fret: 3 },
        { ...base.notes[1], fret: 8 },
        { ...base.notes[2], fret: 13 },
      ] as TriadVoicing["notes"],
    };
    const res = cagedShapeForTriad(wide, STD);
    expect(res.ok).toBe(true);
  });
});
