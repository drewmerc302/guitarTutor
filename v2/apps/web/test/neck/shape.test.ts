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

describe("the shape of a neck (04 section 3, Shape; J82)", () => {
  it("is a board at least 4 to 1 for any number of frets; Stage keeps 1.5 times per fret, and 3 to 1", () => {
    expect(NECK_SHAPE).toEqual({ screen: 4, stage: 3 });
    expect(FRET_SHAPE).toEqual({ stage: 1.5 });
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
    it(`gives the largest drawing across with the board 4 to 1, whatever the frets: ${name}`, () => {
      for (const length of [900, 1166, 1200, 1585, 2256, 2560]) {
        const horizontal = neck.orientation === "horizontal";
        const size = neckSize(neck, length);
        const along = horizontal ? size.width : size.height;
        const across = largestAcross(neck, length, "screen");
        const label = `${length}: ${shapeOf(neck, along, across)} to 1`;
        expect(shapeOf(neck, along, across), label).toBeGreaterThanOrEqual(NECK_SHAPE.screen - 1e-9);
        // One pixel more and the board is shorter than 4 to 1: this is the largest. No rule per fret holds it lower.
        expect(shapeOf(neck, along, across + 1), label).toBeLessThan(NECK_SHAPE.screen);
      }
    });

    it(`gives the largest drawing across that keeps both rules of Stage: ${name}`, () => {
      for (const length of [900, 1200, 1585, 2256, 2560]) {
        const horizontal = neck.orientation === "horizontal";
        const size = neckSize(neck, length);
        const along = horizontal ? size.width : size.height;
        const across = largestAcross(neck, length, "stage");
        const label = `${length}: ${perFret(neck, along, across)} per fret, ${shapeOf(neck, along, across)} to 1`;
        expect(perFret(neck, along, across), label).toBeGreaterThanOrEqual(FRET_SHAPE.stage - 1e-9);
        expect(shapeOf(neck, along, across), label).toBeGreaterThanOrEqual(NECK_SHAPE.stage - 1e-9);
        const more = across + 1;
        expect(perFret(neck, along, more) < FRET_SHAPE.stage || shapeOf(neck, along, more) < NECK_SHAPE.stage, label).toBe(true);
      }
    });
  }

  it("is the same board for 10, 12 and 24 frets of the same length: a quarter of the length", () => {
    for (const length of [894, 1148, 1166, 1585, 1888, 2256]) {
      for (const frets of [10, 12, 24]) {
        const neck = bareNeck(6, 0, frets);
        const across = largestAcross(neck, length, "screen", false);
        expect(boardAcross(neck, length, across), `${frets} frets, ${length} long`).toBe(Math.floor(length / 4));
      }
    }
  });

  it("keeps the 10 frets of Play at 4 to 1: 1,148 pixels long gives a board 287 high, the shape the owner saw", () => {
    for (const neck of [bareNeck(6, 0, 10), bareNeck(6, 0, 10, "horizontal", "left")]) {
      const across = largestAcross(neck, 1148, "screen");
      expect(neckBox(neck, { width: 1148, height: across }).h).toBe(287);
    }
  });

  it("makes a whole neck about 4 to 1, not the 9 to 1 the rule per fret gave", () => {
    const neck = bareNeck(6, 0, 24);
    const across = largestAcross(neck, 2560, "screen");
    const ratio = shapeOf(neck, 2560, across);
    expect(ratio).toBeGreaterThanOrEqual(4);
    expect(ratio).toBeLessThan(4.02);
  });

  it("measures a drawing held to its length when asked: frets narrower than the drawing would grow to, so that it fits the width", () => {
    const neck = bareNeck(6, 0, 24);
    expect(neckSize(neck, 1585).width).toBeGreaterThan(1585);
    const held = largestAcross(neck, 1585, "screen", false);
    expect(held).toBeLessThan(largestAcross(neck, 1585, "screen"));
    expect(shapeOf(neck, 1585, held)).toBeGreaterThanOrEqual(4 - 1e-9);
    expect(shapeOf(neck, 1585, held + 1)).toBeLessThan(4);
  });

  it("does not count the fret numbers and paddings across", () => {
    // 6 frets, 1,200 long: 4 to 1 gives 300.
    expect(largestAcross(bareNeck(6, 0, 6), 1200, "screen")).toBe(300 + 64);
    // 24 frets, 2,600 long: 4 to 1 gives 650, where the rule per fret gave 300.
    expect(largestAcross(bareNeck(6, 0, 24), 2600, "screen")).toBe(650 + 64);
  });

  it("grows with the length, does not shrink with more frets of the same length, and is larger in Stage", () => {
    const neck = bareNeck(6, 0, 12);
    expect(largestAcross(neck, 1600, "screen")).toBeGreaterThan(largestAcross(neck, 1200, "screen"));
    expect(largestAcross(bareNeck(6, 0, 20), 1600, "screen", false)).toBe(largestAcross(neck, 1600, "screen", false));
    expect(largestAcross(neck, 1200, "stage")).toBeGreaterThan(largestAcross(neck, 1200, "screen"));
  });
});
