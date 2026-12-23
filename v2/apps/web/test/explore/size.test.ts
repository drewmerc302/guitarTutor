import { describe, expect, it } from "vitest";
import { neckBox } from "../../src/neck/layout";
import { BOARD_RATIO, frameFrets, frameSize, MOST_SPACING, PAGE_FRETS, pageOf, shapeHeight, WHOLE_FRETS } from "../../src/screens/explore/size";
import { bareNeck } from "../neck/support/frames";

/** The widths of the main column at the sizes the fit rule names, in the pixels of S = 1, and some between. */
const WIDTHS = [700, 716, 736, 894, 930, 1035, 1091, 1092, 1170, 1206, 1327, 2043] as const;

describe("the frame of the neck in Explore (spec 04 section 3.2, DX-06)", () => {
  it("shows the whole neck where a fret can be 44 px wide on average, else 12 frets", () => {
    // The whole neck is drawn 24.8 frets wide, the open strings included: 44 px a fret is 1091.2 px.
    expect(frameFrets(1091)).toBe(PAGE_FRETS);
    expect(frameFrets(1092)).toBe(WHOLE_FRETS);
    expect(frameFrets(736)).toBe(12);
    expect(frameFrets(1206)).toBe(24);
  });

  it("puts a window of frets on the page its middle is in", () => {
    expect(pageOf(0, 12)).toBe(0);
    expect(pageOf(12, 24)).toBe(12);
    expect(pageOf(3, 9)).toBe(0);
    expect(pageOf(10, 17)).toBe(12);
    expect(pageOf(0, 24)).toBe(0);
  });

  it("draws one box whatever frets are in view and whatever the lens: its size is the width's and the room's alone", () => {
    for (const width of WIDTHS) {
      for (const room of [180, 248, 340, 600]) {
        const sizes = [bareNeck(6, 0, 12), bareNeck(6, 12, 24), bareNeck(6, 0, 24), bareNeck(6, 3, 9)].map((n) => frameSize(n, width, room));
        expect(new Set(sizes.map((s) => `${String(s.width)}x${String(s.height)}`)).size, `${String(width)} by ${String(room)}`).toBe(1);
      }
    }
  });
});

describe("the shape of the neck in Explore (spec 04 section 3, Shape, ledger J82)", () => {
  it("keeps the board at least 4 to 1, length to height, for any number of frets, and the strings at most 46 px apart", () => {
    expect(BOARD_RATIO).toBe(4);
    expect(MOST_SPACING).toBe(46);
    for (const strings of [6, 7]) {
      for (const width of WIDTHS) {
        for (const [lo, hi] of [[0, 12], [12, 24], [0, 24]] as const) {
          const neck = bareNeck(strings, lo, hi);
          const size = frameSize(neck, width, 5000);
          const box = neckBox(neck, size);
          const label = `${String(strings)} strings, ${String(width)} wide, frets ${String(lo)} to ${String(hi)}`;
          // Where the shape would bring the strings closer than a marker needs, the marker wins (26 px apart).
          if (shapeHeight(strings, width) < 26 * strings + 64) {
            expect(size.height, label).toBe(26 * strings + 64);
            continue;
          }
          expect(size.width / box.h, label).toBeGreaterThanOrEqual(BOARD_RATIO - 0.01);
          expect((size.height - 64) / strings, label).toBeLessThanOrEqual(MOST_SPACING);
          // Where the window has the room, the neck is as high as its shape allows: the rest of the height stays empty.
          expect(size.height, label).toBe(shapeHeight(strings, width));
        }
      }
    }
  });

  it("is as high as the room under it, where that is less than its shape", () => {
    const neck = bareNeck(6, 0, 12);
    expect(frameSize(neck, 1206, 300).height).toBe(300);
    expect(frameSize(neck, 1206, 300).width).toBe(1206);
  });

  it("never lets the strings come closer than 26 px, or 20 on a window under 720 px tall (CX-03): the marker wins over the room", () => {
    const neck = bareNeck(6, 0, 12);
    expect(frameSize(neck, 736, 100).height).toBe(26 * 6 + 64);
    // On a short window the margins close too, to 14 above and 38 below (J78).
    expect(frameSize(neck, 736, 100, true).height).toBe(20 * 6 + 14 + 38);
  });

  it("lies upright where the neck is set upright: the strings 46 apart, down the room", () => {
    for (const [width, room] of [[342, 700], [390, 700], [600, 800]] as const) {
      const neck = bareNeck(6, 3, 9, "vertical");
      const size = frameSize(neck, width, room);
      expect(size.width, `${String(width)} wide`).toBeLessThanOrEqual(Math.max(width, 46 * 6 + 64));
      expect((size.width - 64) / 6).toBeGreaterThanOrEqual(46);
      expect(size.height, `${String(room)} high`).toBeLessThanOrEqual(room);
    }
  });
});
