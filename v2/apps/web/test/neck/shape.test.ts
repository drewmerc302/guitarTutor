import { describe, expect, it } from "vitest";
import { FRET_SHAPE, fretsDrawn, largestAcross, NECK_SHAPE } from "../../src/neck";
import { neckBox, neckSize } from "../../src/neck/layout";
import { bareNeck } from "./support/frames";

type Neck = ReturnType<typeof bareNeck>;

/** The board across: the outer edges of the strings' lanes, without the fret numbers and the padding. */
function boardAcross(neck: Neck, along: number, across: number): number {
  const horizontal = neck.orientation === "horizontal";
  const box = neckBox(neck, horizontal ? { width: along, height: across } : { width: across, height: along });
  return horizontal ? box.h : box.w;
}

/** How many times longer than high the board is: the whole length of the drawing, open column and nut included, over the outer edges of the strings. */
const shapeOf = (neck: Neck, along: number, across: number): number => along / boardAcross(neck, along, across);

/** How many times longer than the strings are apart a fret drawn is on average: the two ends of the drawing (the nut and open strings, the neck running on) count as a fret each. */
const perFret = (neck: Neck, along: number, across: number): number => along / (fretsDrawn(neck) + 2) / (boardAcross(neck, along, across) / neck.strings);

describe("the shape of a neck, measured per fret", () => {
  it("is a fret at least twice as long as the strings are apart, 1.5 times in Stage; and a short stretch no less than 4 to 1 (3 to 1 in Stage)", () => {
    expect(FRET_SHAPE).toEqual({ screen: 2, stage: 1.5 });
    expect(NECK_SHAPE).toEqual({ screen: 4, stage: 3 });
  });

  it("counts the frets drawn: from the nut, or from the wire before the first fret in view, to the last", () => {
    expect(fretsDrawn(bareNeck(6, 0, 10))).toBe(10);
    expect(fretsDrawn(bareNeck(6, 3, 13))).toBe(11);
    expect(fretsDrawn(bareNeck(6, 0, 24))).toBe(24);
    expect(fretsDrawn(bareNeck(6, 0, 6, "vertical"))).toBe(6);
  });

  const necks = [6, 7].flatMap((strings) =>
    (["right", "left"] as const).flatMap((hand) =>
      [
        [0, 6],
        [9, 17],
        [0, 12],
        [0, 24],
      ].flatMap(([lo, hi]) => [
        [`${strings} strings, ${hand}-handed, frets ${lo} to ${hi}`, bareNeck(strings, lo as number, hi as number, "horizontal", hand)] as const,
        [`${strings} strings, ${hand}-handed, frets ${lo} to ${hi}, upright`, bareNeck(strings, lo as number, hi as number, "vertical", hand)] as const,
      ]),
    ),
  );

  for (const [name, neck] of necks) {
    for (const kind of ["screen", "stage"] as const) {
      it(`gives the largest drawing across that keeps both rules (${kind}): ${name}`, () => {
        for (const length of [900, 1200, 1585, 2256, 2560]) {
          const horizontal = neck.orientation === "horizontal";
          const size = neckSize(neck, length);
          const along = horizontal ? size.width : size.height;
          const across = largestAcross(neck, length, kind);
          const label = `${length}: ${perFret(neck, along, across)} per fret, ${shapeOf(neck, along, across)} to 1`;
          expect(perFret(neck, along, across), label).toBeGreaterThanOrEqual(FRET_SHAPE[kind] - 1e-9);
          expect(shapeOf(neck, along, across), label).toBeGreaterThanOrEqual(NECK_SHAPE[kind] - 1e-9);
          // One pixel more and one of the two no longer holds: this is the largest.
          const more = across + 1;
          expect(perFret(neck, along, more) < FRET_SHAPE[kind] || shapeOf(neck, along, more) < NECK_SHAPE[kind], label).toBe(true);
        }
      });
    }
  }

  it("keeps the 10 frets of Play at 4 to 1: 1,148 pixels long gives a board 287 high, the shape the owner saw", () => {
    for (const neck of [bareNeck(6, 0, 10), bareNeck(6, 0, 10, "horizontal", "left")]) {
      const across = largestAcross(neck, 1148, "screen");
      expect(neckBox(neck, { width: 1148, height: across }).h).toBe(287);
    }
  });

  it("makes a whole neck about 9 to 1, where the strings may be that close", () => {
    const neck = bareNeck(6, 0, 24);
    const across = largestAcross(neck, 2560, "screen");
    const ratio = shapeOf(neck, 2560, across);
    expect(ratio).toBeGreaterThanOrEqual(8.5);
    expect(ratio).toBeLessThanOrEqual(9.2);
  });

  it("measures a drawing held to its length when asked: frets narrower than the drawing would grow to, so that it fits the width", () => {
    const neck = bareNeck(6, 0, 24);
    expect(neckSize(neck, 1585).width).toBeGreaterThan(1585);
    const held = largestAcross(neck, 1585, "screen", false);
    expect(held).toBeLessThan(largestAcross(neck, 1585, "screen"));
    expect(perFret(neck, 1585, held)).toBeGreaterThanOrEqual(2 - 1e-9);
  });

  it("does not count the fret numbers and paddings across", () => {
    // 6 frets, 1,200 long: 4 to 1 gives 300, per fret 1200 / 8 / 2 = 75 a string, 450: the first is the lower.
    expect(largestAcross(bareNeck(6, 0, 6), 1200, "screen")).toBe(300 + 64);
    // 24 frets, 2,600 long: per fret 2600 / 26 / 2 = 50 a string, 300; 4 to 1 would give 650.
    expect(largestAcross(bareNeck(6, 0, 24), 2600, "screen")).toBe(300 + 64);
  });

  it("grows with the length, shrinks with more frets, and is larger in Stage", () => {
    const neck = bareNeck(6, 0, 12);
    expect(largestAcross(neck, 1600, "screen")).toBeGreaterThan(largestAcross(neck, 1200, "screen"));
    expect(largestAcross(bareNeck(6, 0, 20), 1600, "screen")).toBeLessThan(largestAcross(neck, 1600, "screen"));
    expect(largestAcross(neck, 1200, "stage")).toBeGreaterThan(largestAcross(neck, 1200, "screen"));
  });
});
