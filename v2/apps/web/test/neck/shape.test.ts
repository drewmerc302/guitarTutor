import { describe, expect, it } from "vitest";
import { largestAcross, NECK_SHAPE } from "../../src/neck";
import { neckBox, neckSize } from "../../src/neck/layout";
import { bareNeck } from "./support/frames";

/** How many times longer than high the board is: the whole length of the drawing, open column and nut included (04 section 3, "or the edge of the drawing"), over the outer edges of the strings. */
function shapeOf(neck: ReturnType<typeof bareNeck>, along: number, across: number): number {
  const horizontal = neck.orientation === "horizontal";
  const box = neckBox(neck, horizontal ? { width: along, height: across } : { width: across, height: along });
  return horizontal ? along / box.h : along / box.w;
}

describe("the shape of a neck", () => {
  it("is 4 to 1, and 3 to 1 in Stage", () => {
    expect(NECK_SHAPE).toEqual({ screen: 4, stage: 3 });
  });

  const necks = [6, 7].flatMap((strings) =>
    (["right", "left"] as const).flatMap((hand) => [
      [`${strings} strings, ${hand}-handed, nut in view`, bareNeck(strings, 0, 8, "horizontal", hand)] as const,
      [`${strings} strings, ${hand}-handed, no nut`, bareNeck(strings, 9, 17, "horizontal", hand)] as const,
      [`${strings} strings, ${hand}-handed, capo`, bareNeck(strings, 0, 8, "horizontal", hand, 2)] as const,
      [`${strings} strings, ${hand}-handed, upright`, bareNeck(strings, 0, 8, "vertical", hand)] as const,
    ]),
  );

  for (const [name, neck] of necks) {
    for (const ratio of [NECK_SHAPE.screen, NECK_SHAPE.stage]) {
      it(`gives the largest drawing across that keeps the board ${ratio} times as long as high: ${name}`, () => {
        for (const length of [900, 1200, 1585, 2256]) {
          const horizontal = neck.orientation === "horizontal";
          const size = neckSize(neck, length);
          const along = horizontal ? size.width : size.height;
          const across = largestAcross(neck, length, ratio);
          expect(shapeOf(neck, along, across), `${length}`).toBeGreaterThanOrEqual(ratio);
          // One pixel more and it is no longer the shape: this is the largest.
          expect(shapeOf(neck, along, across + 1), `${length}`).toBeLessThan(ratio);
        }
      });
    }
  }

  it("does not count the fret numbers and paddings across: the drawing is the board over the ratio, and its margins", () => {
    expect(largestAcross(bareNeck(6, 0, 8), 1200, 4)).toBe(300 + 64);
  });

  it("counts the whole length of the drawing, open column and nut included: 1,148 pixels long gives a board 287 high, the shape the owner saw", () => {
    for (const neck of [bareNeck(6, 0, 8), bareNeck(6, 9, 17), bareNeck(6, 0, 8, "horizontal", "left")]) {
      const across = largestAcross(neck, 1148, 4);
      expect(neckBox(neck, { width: 1148, height: across }).h).toBe(287);
    }
  });

  it("grows with the length and shrinks with the ratio", () => {
    const neck = bareNeck(6, 0, 8);
    expect(largestAcross(neck, 1600, 4)).toBeGreaterThan(largestAcross(neck, 1200, 4));
    expect(largestAcross(neck, 1200, 3)).toBeGreaterThan(largestAcross(neck, 1200, 4));
  });
});
