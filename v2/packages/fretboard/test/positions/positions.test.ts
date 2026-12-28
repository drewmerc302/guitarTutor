import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import { SCALES, scalePcs } from "@gt/theory";
import type { Fretted, Instrument, PitchClass, Position, PositionSystem, ScaleId } from "@gt/contracts";
import { TUNINGS, makeInstrument } from "../../src/instrument/index.js";
import { cagedLetterFor, outline, positionContaining, positions } from "../../src/positions/index.js";

function build(tuning: readonly number[], capo = 0, frets = 24): Instrument {
  const r = makeInstrument(tuning, capo, frets);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}
const STD = build(TUNINGS.standard.tuning);
const DROP_D = build(TUNINGS["drop-d"].tuning);
const SEVEN = build(TUNINGS["seven-string-standard"].tuning);

function get(inst: Instrument, tonic: PitchClass, scale: ScaleId, system: PositionSystem): Position[] {
  const r = positions(inst, tonic, scale, system);
  if (!r.ok) throw new Error(`positions failed: ${r.reason}`);
  return r.value;
}
function byId(list: Position[], id: string): Position {
  const p = list.find((x) => x.id === id);
  if (p === undefined) throw new Error(`no position ${id}`);
  return p;
}
function pcOf(inst: Instrument, n: Fretted): number {
  return ((inst.tuning[n.string - 1] as number) + inst.capo + n.fret) % 12;
}
function fretsOn(pos: Position, string: number): number[] {
  return pos.notes.filter((n) => n.string === string).map((n) => n.fret);
}
const key = (n: Fretted): string => `${n.string}:${n.fret}`;
const mod12 = (x: number): number => ((x % 12) + 12) % 12;
const SEVEN_NOTE: ScaleId[] = (Object.keys(SCALES) as ScaleId[]).filter((id) => SCALES[id].intervals.length === 7);
const TONICS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as PitchClass[];
const PENTATONICS: ScaleId[] = ["major-pentatonic", "minor-pentatonic"];

describe("positions", () => {
  test("NK-PO-1 A minor pentatonic box 1 is frets 5,8 / 5,7 / 5,7 / 5,7 / 5,8 / 5,8 from string 6 to string 1", () => {
    const box1 = byId(get(STD, 9, "minor-pentatonic", "box"), "box-1");
    const want: [number, number][] = [
      [6, 5], [6, 8],
      [5, 5], [5, 7],
      [4, 5], [4, 7],
      [3, 5], [3, 7],
      [2, 5], [2, 8],
      [1, 5], [1, 8],
    ];
    expect(box1.notes.map((n) => [n.string, n.fret])).toEqual(want);
    expect(box1.system).toBe("box");
    expect(box1.label).toBe("Box 1");
    expect(box1.loFret).toBe(5);
    expect(box1.hiFret).toBe(8);
  });

  test("NK-PO-2 every 3NPS position of every seven-note scale in every key has exactly 18 notes on a 6-string", () => {
    expect(SEVEN_NOTE).toHaveLength(30);
    for (const scale of SEVEN_NOTE) {
      for (const tonic of TONICS) {
        const list = get(STD, tonic, scale, "3nps");
        expect(list.map((p) => p.id)).toEqual(["3nps-1", "3nps-2", "3nps-3", "3nps-4", "3nps-5", "3nps-6", "3nps-7"]);
        const pcs = new Set<number>(scalePcs(tonic, scale));
        for (const p of list) {
          expect(p.notes, `${scale} on ${tonic}, ${p.id}`).toHaveLength(18);
          for (let s = 1; s <= 6; s++) expect(fretsOn(p, s), `${scale} ${tonic} ${p.id} string ${s}`).toHaveLength(3);
          for (const n of p.notes) expect(pcs.has(pcOf(STD, n))).toBe(true);
        }
      }
    }
  });

  test("NK-PO-3 the five CAGED positions of C major together cover every C major note between frets 0 and 12", () => {
    const list = get(STD, 0, "ionian", "caged");
    expect(list).toHaveLength(5);
    const covered = new Set(list.flatMap((p) => p.notes.map(key)));
    const pcs = new Set<number>(scalePcs(0, "ionian"));
    for (let s = 1; s <= 6; s++) {
      for (let f = 0; f <= 12; f++) {
        const n = { string: s, fret: f };
        if (pcs.has(pcOf(STD, n))) expect(covered.has(key(n)), `string ${s} fret ${f}`).toBe(true);
      }
    }
    for (const p of list) for (const n of p.notes) expect(pcs.has(pcOf(STD, n))).toBe(true);
  });

  test("NK-PO-4 A major CAGED positions are labelled, in ascending fret order from the nut, A G E D C", () => {
    const list = [...get(STD, 9, "ionian", "caged")].sort((a, b) => a.loFret - b.loFret || a.hiFret - b.hiFret);
    expect(list.map((p) => p.id)).toEqual(["A", "G", "E", "D", "C"]);
    expect(list.map((p) => p.label)).toEqual(["A shape", "G shape", "E shape", "D shape", "C shape"]);
    expect(list.map((p) => cagedLetterFor(p))).toEqual(["A", "G", "E", "D", "C"]);
    for (const p of list) expect(p.label).not.toMatch(/\d/);
    expect(list[0]?.loFret).toBe(0);
  });

  test("NK-PO-5 adjacent pentatonic boxes share exactly one note per string (the upper note of one is the lower note of the next)", () => {
    for (const scale of PENTATONICS) {
      for (const tonic of TONICS) {
        const boxes = get(STD, tonic, scale, "box");
        expect(boxes).toHaveLength(5);
        // Box k and box k+1 (cyclically) share one note per string, up to the octave.
        for (let k = 1; k <= 5; k++) {
          const a = byId(boxes, `box-${k}`);
          const b = byId(boxes, `box-${(k % 5) + 1}`);
          for (let s = 1; s <= 6; s++) {
            const [aLo, aHi] = fretsOn(a, s) as [number, number];
            const [bLo, bHi] = fretsOn(b, s) as [number, number];
            const shared = [aLo, aHi].filter((x) => [bLo, bHi].some((y) => mod12(x) === mod12(y)));
            expect(shared, `${scale} ${tonic} box ${k} string ${s}`).toEqual([aHi]);
            expect(mod12(aHi)).toBe(mod12(bLo));
          }
        }
        // Neighbours on the neck share the very same fret.
        const sorted = [...boxes].sort((x, y) => x.loFret - y.loFret);
        for (let i = 0; i + 1 < sorted.length; i++) {
          const a = sorted[i] as Position;
          const b = sorted[i + 1] as Position;
          for (let s = 1; s <= 6; s++) {
            const shared = fretsOn(a, s).filter((f) => fretsOn(b, s).includes(f));
            expect(shared, `${scale} ${tonic} ${a.id}/${b.id} string ${s}`).toEqual([fretsOn(a, s)[1]]);
            expect(fretsOn(b, s)[0]).toBe(fretsOn(a, s)[1]);
          }
        }
      }
    }
  });

  test("NK-PO-6 positions work in drop D and on 7 strings (counts scale with string count)", () => {
    for (const [inst, strings] of [
      [DROP_D, 6],
      [SEVEN, 7],
    ] as const) {
      const pent = new Set<number>(scalePcs(9, "minor-pentatonic"));
      const boxes = get(inst, 9, "minor-pentatonic", "box");
      expect(boxes).toHaveLength(5);
      for (const p of boxes) {
        expect(p.notes).toHaveLength(2 * strings);
        for (const n of p.notes) {
          expect(pent.has(pcOf(inst, n))).toBe(true);
          expect(n.fret).toBeGreaterThanOrEqual(0);
        }
      }
      const major = new Set<number>(scalePcs(0, "ionian"));
      const nps = get(inst, 0, "ionian", "3nps");
      expect(nps).toHaveLength(7);
      for (const p of nps) {
        expect(p.notes).toHaveLength(3 * strings);
        for (let s = 1; s <= strings; s++) expect(fretsOn(p, s)).toHaveLength(3);
        for (const n of p.notes) expect(major.has(pcOf(inst, n))).toBe(true);
      }
      const caged = get(inst, 0, "ionian", "caged");
      expect(caged.map((p) => p.id).sort()).toEqual(["A", "C", "D", "E", "G"]);
      for (const p of caged) {
        expect(p.notes.some((n) => n.string === strings)).toBe(true);
        for (const n of p.notes) expect(major.has(pcOf(inst, n))).toBe(true);
      }
    }
    expect(get(SEVEN, 0, "dorian", "3nps").every((p) => p.notes.length === 21)).toBe(true);
  });

  test("NK-PO-7 outline of box 1 returns one closed polygon with no holes", () => {
    const box1 = byId(get(STD, 9, "minor-pentatonic", "box"), "box-1");
    const o = outline(box1);
    expect(o.polygons).toHaveLength(1);
    const v = o.polygons[0]?.vertices ?? [];
    expect(v.length).toBeGreaterThanOrEqual(4);
    // Rectilinear and closed: every edge, including last to first, is axis-aligned and non-degenerate.
    for (let i = 0; i < v.length; i++) {
      const p = v[i] as { x: number; y: number };
      const q = v[(i + 1) % v.length] as { x: number; y: number };
      expect(p.x === q.x || p.y === q.y).toBe(true);
      expect(p.x === q.x && p.y === q.y).toBe(false);
    }
    // No holes: the polygon's area equals the number of cells.
    let twice = 0;
    for (let i = 0; i < v.length; i++) {
      const p = v[i] as { x: number; y: number };
      const q = v[(i + 1) % v.length] as { x: number; y: number };
      twice += p.x * q.y - q.x * p.y;
    }
    expect(Math.abs(twice) / 2).toBe(o.cells.length);
    const cells = new Set(o.cells.map(key));
    for (const n of box1.notes) expect(cells.has(key(n))).toBe(true);
    expect(new Set(v.map((p) => `${p.x},${p.y}`))).toEqual(
      new Set(["4,0", "8,0", "8,2", "7,2", "7,5", "8,5", "8,6", "4,6"]),
    );
  });

  test("B minor pentatonic box 1 anchors at fret 7 (E shape) and box 3 at fret 12 (C shape)", () => {
    const boxes = get(STD, 11, "minor-pentatonic", "box");
    const box1 = byId(boxes, "box-1");
    const box3 = byId(boxes, "box-3");
    expect(fretsOn(box1, 6)[0]).toBe(7);
    expect([box1.loFret, box1.hiFret]).toEqual([7, 10]);
    expect(fretsOn(box3, 6)[0]).toBe(12);
    expect(box3.notes.map((n) => [n.string, n.fret])).toEqual([
      [6, 12], [6, 14],
      [5, 12], [5, 14],
      [4, 12], [4, 14],
      [3, 11], [3, 14],
      [2, 12], [2, 15],
      [1, 12], [1, 14],
    ]);
    expect(cagedLetterFor(box1)).toBe("E");
    expect(cagedLetterFor(box3)).toBe("C");
    expect(boxes.map((p) => cagedLetterFor(p))).toEqual(["E", "D", "C", "A", "G"]);
  });

  test("positions sets shape on every CAGED position and pentatonic box, never on 3NPS", () => {
    expect(get(STD, 9, "minor-pentatonic", "box").map((p) => p.shape)).toEqual(["E", "D", "C", "A", "G"]);
    expect(get(STD, 9, "ionian", "caged").map((p) => p.shape)).toEqual(["A", "G", "E", "D", "C"]);
    for (const p of get(STD, 9, "ionian", "caged")) expect(p.shape).toBe(p.id);
    for (const p of get(STD, 9, "ionian", "3nps")) expect(p.shape).toBeUndefined();
    // Without a shape field, cagedLetterFor keeps its old derivation.
    const bare: Position = { ...byId(get(STD, 9, "minor-pentatonic", "box"), "box-3") };
    delete bare.shape;
    expect(cagedLetterFor(bare)).toBe("C");
  });

  test("a 7-string reads its box on string 6 (the E string), so box 1 is not the E shape", () => {
    // On the seven-string the lowest string is B. Box 1 of A minor pentatonic puts A, C on string 7
    // (frets 10, 13) and D, E on string 6 (frets 10, 12), the start of the six-string box 3. The CAGED
    // forms live on strings 6 to 1, so the 7-string box k is the six-string box k + 2, shape order
    // E D C A G: box 1 = C, box 2 = A, box 3 = G, box 4 = E, box 5 = D.
    const boxes = get(SEVEN, 9, "minor-pentatonic", "box");
    expect(boxes.map((p) => p.shape)).toEqual(["C", "A", "G", "E", "D"]);
    expect(boxes.map((p) => cagedLetterFor(p))).toEqual(["C", "A", "G", "E", "D"]);
    const upper = byId(boxes, "box-1").notes.filter((n) => n.string <= 6);
    const six = byId(get(STD, 9, "minor-pentatonic", "box"), "box-3").notes;
    expect(upper.map(key)).toEqual(six.map(key));
  });

  test("positionContaining picks the box covering the most notes; preferId wins ties; empty list fails", () => {
    const boxes = get(STD, 11, "minor-pentatonic", "box");
    const lick: Fretted[] = [
      { string: 3, fret: 9 },
      { string: 2, fret: 7 },
      { string: 2, fret: 10 },
      { string: 1, fret: 7 },
    ];
    const r1 = positionContaining(boxes, lick);
    expect(r1.ok && r1.value.position.id).toBe("box-1");
    expect(r1.ok && r1.value.covered).toBe(4);
    expect(r1.ok && boxes[r1.value.index]?.id).toBe("box-1");
    const r3 = positionContaining(boxes, [
      { string: 3, fret: 14 },
      { string: 2, fret: 15 },
      { string: 1, fret: 12 },
    ]);
    expect(r3.ok && r3.value.position.id).toBe("box-3");
    // String 1 fret 10 is in box 1 and box 2 only.
    const tie = [{ string: 1, fret: 10 }];
    const first = positionContaining(boxes, tie);
    expect(first.ok && first.value.position.id).toBe("box-1");
    const preferred = positionContaining(boxes, tie, { preferId: "box-2" });
    expect(preferred.ok && preferred.value.position.id).toBe("box-2");
    const none = positionContaining([], tie);
    expect(none.ok).toBe(false);
    expect(!none.ok && none.reason).toBe("no-candidates");
  });

  test("unsupported scales fail with unsupported-scale; positions are frozen", () => {
    const bad = (scale: ScaleId, system: PositionSystem): string | null => {
      const r = positions(STD, 0, scale, system);
      return r.ok ? null : r.reason;
    };
    expect(bad("ionian", "box")).toBe("unsupported-scale");
    expect(bad("minor-blues", "box")).toBe("unsupported-scale");
    expect(bad("minor-pentatonic", "3nps")).toBe("unsupported-scale");
    expect(bad("in-sen", "caged")).toBe("unsupported-scale");
    const p = byId(get(STD, 9, "minor-pentatonic", "box"), "box-1");
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.notes)).toBe(true);
    expect(Object.isFrozen(p.notes[0])).toBe(true);
  });

  test("property: the five boxes together cover every scale note between their lowest and highest frets", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 11 }), fc.constantFrom(...PENTATONICS), (t, scale) => {
        const tonic = t as PitchClass;
        const boxes = get(STD, tonic, scale, "box");
        const lo = Math.min(...boxes.map((p) => p.loFret));
        const hi = Math.max(...boxes.map((p) => p.hiFret));
        const covered = new Set(boxes.flatMap((p) => p.notes.map(key)));
        const pcs = new Set<number>(scalePcs(tonic, scale));
        for (let s = 1; s <= 6; s++) {
          for (let f = lo; f <= hi; f++) {
            const n = { string: s, fret: f };
            if (pcs.has(pcOf(STD, n)) && !covered.has(key(n))) return false;
          }
        }
        return true;
      }),
      fcParams,
    );
  });
});

describe("CAGED positions with a capo or another tuning", () => {
  /** The notes of each shape by its letter; the order in the list may differ, as it follows the frets. */
  const notesOf = (list: Position[]): Record<string, string[]> => Object.fromEntries(list.map((p) => [p.id, p.notes.map(key)]));
  const CAGED_SCALES = (Object.keys(SCALES) as ScaleId[]).filter((id) => positions(STD, 0 as PitchClass, id, "caged").ok);
  const down = (tonic: PitchClass, semitones: number): PitchClass => mod12(tonic - semitones) as PitchClass;

  test("A major with a capo at fret 2 is G major counted from the capo: the E shape is at frets 2 to 5", () => {
    const e = byId(get(build(TUNINGS.standard.tuning, 2), 9 as PitchClass, "ionian", "caged"), "E");
    expect([e.loFret, e.hiFret]).toEqual([2, 5]);
    expect(fretsOn(e, 6)).toEqual([2, 3, 5]);
  });

  test("on every tuning, a capo at fret n gives the shapes of the key n semitones lower", () => {
    for (const { id, tuning } of Object.values(TUNINGS)) {
      const open = build(tuning);
      for (let capo = 1; capo <= 12; capo++) {
        const inst = { ...open, capo };
        for (const tonic of TONICS) {
          for (const scale of CAGED_SCALES) {
            const got = notesOf(get(inst, tonic, scale, "caged"));
            const want = notesOf(get(open, down(tonic, capo), scale, "caged"));
            if (JSON.stringify(got) !== JSON.stringify(want)) expect(got, `${id} capo ${capo} tonic ${tonic} ${scale}`).toEqual(want);
          }
        }
      }
    }
  });

  test("standard tuning moved as a whole gives the shapes of the key moved the other way", () => {
    const moved = (by: number): Instrument => build(TUNINGS.standard.tuning.map((m) => m + by));
    expect(moved(-1).tuning).toEqual(TUNINGS["half-step-down"].tuning);
    expect(moved(-2).tuning).toEqual(TUNINGS["whole-step-down"].tuning);
    for (const by of [-5, -4, -3, -2, -1, 1, 2]) {
      for (const tonic of TONICS) {
        for (const scale of ["ionian", "aeolian", "minor-pentatonic"] as const) {
          expect(notesOf(get(moved(by), tonic, scale, "caged")), `moved ${by} tonic ${tonic} ${scale}`).toEqual(notesOf(get(STD, down(tonic, by), scale, "caged")));
        }
      }
    }
  });

  test("drop C follows the five strings that are a whole step down", () => {
    const upper = (p: Position): string[] => p.notes.filter((n) => n.string < 6).map(key);
    for (const tonic of TONICS) {
      const whole = get(build(TUNINGS["whole-step-down"].tuning), tonic, "ionian", "caged");
      const drop = get(build(TUNINGS["drop-c"].tuning), tonic, "ionian", "caged");
      for (const p of drop) expect(upper(p), `${p.id} tonic ${tonic}`).toEqual(upper(byId(whole, p.id)));
    }
  });

  test("where most strings are not moved alike, the shapes stay at standard's frets", () => {
    // String n of a bass is string n + 2 of a guitar, whatever its octave.
    const kept = ["drop-d", "dadgad", "open-g", "open-d", "open-e", "open-a", "open-c", "seven-string-standard", "eight-string-standard", "bass-four-standard", "bass-five-standard"] as const;
    for (const id of kept) {
      const inst = build(TUNINGS[id].tuning);
      const up = inst.tuning.length < 6 ? 2 : 0;
      const same = inst.tuning.flatMap((m, i) => (TUNINGS.standard.tuning[i + up] !== undefined && mod12(m - (TUNINGS.standard.tuning[i + up] as number)) === 0 ? [i + 1] : []));
      expect(same.length, id).toBeGreaterThan(1);
      for (const tonic of TONICS) {
        const std = get(STD, tonic, "ionian", "caged");
        for (const p of get(inst, tonic, "ionian", "caged")) {
          for (const s of same) expect(fretsOn(p, s), `${id} ${p.id} string ${s} tonic ${tonic}`).toEqual(fretsOn(byId(std, p.id), s + up));
        }
      }
    }
  });
});

describe("diagonals and blues boxes", () => {
  /** The frets of a position from string 6 to string 1. */
  const frets = (p: Position): number[][] => [6, 5, 4, 3, 2, 1].map((s) => fretsOn(p, s));

  test("a pentatonic has two diagonals, each one block on a pair of strings that moves up the neck", () => {
    const [one, two] = get(STD, 9, "minor-pentatonic", "diagonal") as [Position, Position];
    expect(frets(one)).toEqual([[3, 5], [3, 5, 7], [5, 7], [5, 7, 9], [8, 10], [8, 10, 12]]);
    expect(frets(two)).toEqual([[8, 10, 12], [10, 12], [10, 12, 14], [12, 14], [13, 15, 17], [15, 17]]);
    expect(one.parts?.map((p) => p.map(key))).toEqual([["6:3", "6:5", "5:3", "5:5", "5:7"], ["4:5", "4:7", "3:5", "3:7", "3:9"], ["2:8", "2:10", "1:8", "1:10", "1:12"]]);
    expect(outline(one).polygons).toHaveLength(3);
    expect(get(STD, 0, "major-pentatonic", "diagonal").map(frets)).toEqual([one, two].map(frets));
  });

  test("a seven-note scale has one, three octaves from tonic to tonic", () => {
    const [a, ...rest] = get(STD, 9, "ionian", "diagonal") as [Position];
    expect(rest).toEqual([]);
    expect(frets(a)).toEqual([[5, 7, 9, 10], [7, 9, 11, 12], [9, 11, 12, 14], [11, 13, 14, 16], [14, 15, 17, 19], [16, 17]]);
    expect(outline(a).polygons).toHaveLength(1);
  });

  test("the blues boxes are the same for the minor and the major pentatonic, and end with all four in order", () => {
    const boxes = get(STD, 9, "minor-pentatonic", "blues");
    expect(boxes.map((p) => [p.id, p.label, p.loFret, p.hiFret])).toEqual([
      ["blues-1", "Minor box", 5, 8],
      ["blues-2", "Albert King box", 8, 10],
      ["blues-3", "B.B. King box", 9, 12],
      ["blues-4", "Major box", 14, 17],
      ["blues-all", "All four boxes", 5, 17],
    ]);
    expect(frets(byId(boxes, "blues-3"))).toEqual([[], [], [], [9, 11], [10, 12], [10, 12]]);
    expect(byId(boxes, "blues-1").color?.map(key)).toEqual(["3:6", "2:7", "1:7"]);
    expect(byId(boxes, "blues-all").parts).toEqual(boxes.slice(0, 4).map((p) => p.notes));
    expect(get(STD, 9, "major-pentatonic", "blues")).toEqual(boxes);
  });

  test("every key keeps the notes of the scale or the box, with a capo and a dropped string too", () => {
    const degrees = (i: Instrument, tonic: PitchClass): number[][] => get(i, tonic, "minor-pentatonic", "blues").map((p) => p.notes.map((n) => mod12(pcOf(i, n) - tonic)));
    for (const inst of [STD, DROP_D, build(TUNINGS.standard.tuning, 3)]) {
      for (const t of TONICS) {
        const scale = new Set<number>(scalePcs(t, "minor-pentatonic"));
        for (const p of get(inst, t, "minor-pentatonic", "diagonal")) expect(p.notes.every((n) => scale.has(pcOf(inst, n)))).toBe(true);
        // In E flat with the low string dropped the last note of the major box is past fret 24.
        if (inst !== DROP_D || t !== 3) expect(degrees(inst, t)).toEqual(degrees(STD, 9));
      }
    }
  });

  test("a scale without them is refused", () => {
    expect(positions(STD, 9, "ionian", "blues")).toEqual({ ok: false, reason: "unsupported-scale" });
  });
});
