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

  test("VM-1 proportional spacing for a 15-fret viewport from the nut, fret 12 at half the scale length", () => {
    const neck = neckVM(input(0, 15));
    expect(neck.nut).not.toBeNull();
    expect(neck.nut?.kind).toBe("nut");
    const nutX = neck.nut?.line.from.x as number;
    const xs = wireXs(neck);
    const x12 = xs.get(12) as number;
    const x15 = xs.get(15) as number;
    // Scale length S is fixed by the equal-temperament position of wire 15.
    const scale = (x15 - nutX) / (1 - 2 ** (-15 / 12));
    expect(Math.abs(x12 - nutX - scale / 2)).toBeLessThan(EPS);
    // Spacing shrinks toward the bridge.
    const gap1 = (xs.get(1) as number) - nutX;
    const gap2 = (xs.get(2) as number) - (xs.get(1) as number);
    expect(gap1).toBeGreaterThan(gap2);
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
});
