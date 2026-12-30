import { describe, expect, test } from "vitest";
import type { Handedness, NeckInput, NeckVM, Orientation, Point } from "@gt/contracts";
import { neckVM } from "../src/index.js";
import { EPS, std } from "./helpers.js";

function input(
  loFret: number,
  hiFret: number,
  orientation: Orientation = "horizontal",
  handedness: Handedness = "right",
): NeckInput {
  return { instrument: std(), viewport: { loFret, hiFret }, orientation, handedness };
}

/** Wire positions along the neck (x of a right-handed horizontal neck), by fret. */
function wireXs(neck: NeckVM): Map<number, number> {
  return new Map(neck.fretWires.map((w) => [w.fret, w.line.from.x]));
}

describe("neckVM", () => {
  test("VM-1 uniform spacing for a 6-fret viewport", () => {
    const neck = neckVM(input(1, 6));
    const xs = [...neck.fretWires].sort((a, b) => a.fret - b.fret).map((w) => w.line.from.x);
    expect(xs.length).toBeGreaterThanOrEqual(6);
    const gaps = xs.slice(1).map((x, i) => x - (xs[i] as number));
    for (const g of gaps) {
      expect(g).toBeGreaterThan(0);
      expect(Math.abs(g - (gaps[0] as number))).toBeLessThan(EPS);
    }
    expect(neck.nut).toBeNull();
    expect(neck.openColumn).toBeNull();
  });

  test("VM-1 the frets of a whole neck taper evenly, the last half as wide as the first", () => {
    const neck = neckVM(input(0, 24));
    expect(neck.nut).not.toBeNull();
    expect(neck.nut?.kind).toBe("nut");
    const nutX = neck.nut?.line.from.x as number;
    const xs = wireXs(neck);
    const gaps = Array.from({ length: 24 }, (_, i) => (xs.get(i + 1) as number) - (i === 0 ? nutX : (xs.get(i) as number)));
    const share = (gaps[1] as number) / (gaps[0] as number);
    for (let i = 1; i < gaps.length; i++) expect(Math.abs((gaps[i] as number) / (gaps[i - 1] as number) - share)).toBeLessThan(EPS);
    // 23 steps from the first fret to the last, and 24 to exactly half.
    expect(Math.abs(share ** 24 - 0.5)).toBeLessThan(EPS);
    expect(neck.openColumn).not.toBeNull();
  });

  test("VM-1 a capo is drawn instead of the nut", () => {
    const inst = { ...std(), capo: 2 };
    const neck = neckVM({ ...input(0, 5), instrument: inst });
    expect(neck.nut?.kind).toBe("capo");
  });

  test("VM-2 left-handed mirrors x; an upright neck has the nut on top and string 6 on the left, or on the right for a left-handed player", () => {
    const flat = (n: NeckVM): Point[] => [
      ...n.fretWires.flatMap((w) => [w.line.from, w.line.to]),
      ...n.stringLines.flatMap((s) => [s.line.from, s.line.to]),
      ...(n.nut === null ? [] : [n.nut.line.from, n.nut.line.to]),
      ...n.inlays.flatMap((i) => i.at),
      ...n.fretNumbers.map((f) => f.at),
    ];
    const base = flat(neckVM(input(0, 5)));
    expect(base.length).toBeGreaterThan(10);
    const left = flat(neckVM(input(0, 5, "horizontal", "left")));
    const vertical = flat(neckVM(input(0, 5, "vertical", "right")));
    const both = flat(neckVM(input(0, 5, "vertical", "left")));
    base.forEach((p, i) => {
      const l = left[i] as Point;
      expect(l.x).toBeCloseTo(1 - p.x, 9);
      expect(l.y).toBeCloseTo(p.y, 9);
      const v = vertical[i] as Point;
      expect(v.x).toBeCloseTo(1 - p.y, 9);
      expect(v.y).toBeCloseTo(p.x, 9);
      // Upright, the hands differ in the side of the strings; the nut stays on top.
      const b = both[i] as Point;
      expect(b.x).toBeCloseTo(p.y, 9);
      expect(b.y).toBeCloseTo(p.x, 9);
    });
    const col = neckVM(input(0, 5)).openColumn;
    const colLeft = neckVM(input(0, 5, "horizontal", "left")).openColumn;
    expect(col).not.toBeNull();
    expect(colLeft?.x).toBeCloseTo(1 - (col?.x ?? 0) - (col?.w ?? 0), 9);
    const colVertical = neckVM(input(0, 5, "vertical", "right")).openColumn;
    expect(colVertical?.h).toBeCloseTo(col?.w ?? -1, 9);
    expect(colVertical?.w).toBeCloseTo(col?.h ?? -1, 9);
  });

  test("VM-2 the neck reports its settings, one line per string, string 1 first", () => {
    const neck = neckVM(input(3, 9, "vertical", "left"));
    expect(neck.orientation).toBe("vertical");
    expect(neck.handedness).toBe("left");
    expect(neck.strings).toBe(6);
    expect(neck.stringLines.map((s) => s.string)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(neck.frets).toEqual({ loFret: 3, hiFret: 9 });
    expect(neck.inlays.map((i) => i.fret)).toEqual([3, 5, 7, 9]);
    expect(neck.inlays.every((i) => i.at.length === (i.double ? 2 : 1))).toBe(true);
    expect(neck.fretNumbers.map((f) => f.label)).toEqual(["3", "4", "5", "6", "7", "8", "9"]);
  });

  test("the dots stay on the frets of the neck with a capo on, while the frets are counted from it", () => {
    const at = (capo: number): Record<number, boolean> => {
      const neck = neckVM({ ...input(0, 24 - capo), instrument: { ...std(), capo, frets: 24 - capo } });
      expect(neck.capo).toBe(capo);
      expect(neck.fretNumbers[0]?.label).toBe("1");
      return Object.fromEntries(neck.inlays.map((i) => [i.fret + capo, i.double]));
    };
    const { 3: third, ...above } = at(0);
    expect(third).toBe(false);
    expect(at(2)).toEqual({ 3: false, ...above });
    // Under the capo itself there is nothing to see.
    expect(at(3)).toEqual(above);
  });
});
