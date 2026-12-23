import { describe, expect, it } from "vitest";
import { largestAcross, neckSize } from "../../src/neck";
import { neckBox } from "../../src/neck/layout";
import { drawingSize, fretRoom, NECK_SHARE } from "../../src/screens/explore/size";
import { bareNeck } from "../neck/support/frames";

describe("the size of the neck in Explore", () => {
  it("aims at 55% of the window's height, but the shape of a fretboard and the marker size come first", () => {
    expect(NECK_SHARE).toBeGreaterThanOrEqual(0.55);
    for (const height of [600, 700, 820, 1080, 1440]) {
      for (const strings of [6, 7]) {
        for (const width of [880, 1136, 1585, 2256]) {
          const neck = bareNeck(strings, 3, 9);
          const size = drawingSize(neck, width, height);
          const least = 26 * strings + 64;
          const most = 46 * strings + 64;
          const shape = largestAcross(neck, width, "screen");
          const label = `${width} by ${height}, ${strings} strings`;
          expect(size.height, label).toBeGreaterThanOrEqual(least);
          expect(size.height, label).toBeLessThanOrEqual(Math.max(least, Math.min(most, shape)));
          expect(size.height, label).toBeLessThanOrEqual(Math.max(least, Math.ceil(0.55 * height)));
          // Where nothing stands in its way it takes its share.
          if (Math.min(shape, Math.ceil(0.55 * height), most) >= least) expect(size.height, label).toBe(Math.min(shape, Math.ceil(0.55 * height), most));
        }
      }
    }
  });

  it("is a fretboard on a large window: the board at least 4 times as long as high, the whole drawing along", () => {
    const neck = bareNeck(6, 3, 15);
    const size = drawingSize(neck, 1585, 1449);
    const box = neckBox(neck, size);
    expect(size.width / box.h).toBeGreaterThanOrEqual(4);
  });

  it("keeps the board at least 4 to 1 for 6 frets, 12 and the whole neck alike (J82), the strings as far apart as that and the 46 px cap allow", () => {
    for (const [lo, hi] of [[3, 9], [0, 12], [0, 24]] as const) {
      for (const width of [876, 1136, 1585, 1857, 2256]) {
        const neck = bareNeck(6, lo, hi);
        const size = drawingSize(neck, width, 1449);
        const spacing = neckBox(neck, size).h / 6;
        const label = `frets ${lo} to ${hi}, ${width} wide: ${spacing} apart`;
        if (spacing > 26.5) expect(size.width / neckBox(neck, size).h, label).toBeGreaterThanOrEqual(4);
        expect(spacing, label).toBeCloseTo(Math.max(26, Math.min(46, Math.floor(size.width / 4) / 6)), 5);
        expect(spacing, label).toBeGreaterThanOrEqual(26);
        expect(spacing, label).toBeLessThanOrEqual(46);
      }
    }
  });

  it("fits the whole neck to the width on a desk, the strings no closer than a marker needs, where a smaller window lets it run on and scroll", () => {
    const whole = bareNeck(6, 0, 24);
    for (const width of [1136, 1408, 1585, 1857, 2256]) {
      const fitted = drawingSize(whole, width, 900, true);
      expect(fitted.width, String(width)).toBe(width);
      expect(neckBox(whole, fitted).h / 6, String(width)).toBeGreaterThanOrEqual(26);
    }
    expect(drawingSize(whole, 1136, 900).width).toBeGreaterThan(1136);
    // A short stretch is drawn as it was: fitting changes nothing where the frets are wide enough.
    expect(drawingSize(bareNeck(6, 0, 12), 1585, 1449, true)).toEqual(drawingSize(bareNeck(6, 0, 12), 1585, 1449));
  });

  it("says how many frets a neck has room for: 120 pixels each, after what the ends keep", () => {
    expect(fretRoom(876)).toBe(6);
    expect(fretRoom(1585)).toBe(12);
    expect(fretRoom(2256)).toBe(17);
    expect(fretRoom(100)).toBe(0);
  });

  it("shows a large window no fewer frets than it showed before the scale and the panel took their share of the width, the strings coming closer to fit them", () => {
    // Before the scale a window 1889 wide gave the neck 1585 px: 12 frets.
    expect(fretRoom(1585)).toBe(12);
    // The same window now gives it 847 px beside the panel; the frets run shorter (twice the least spacing) and it still shows 12.
    expect(fretRoom(847, 1889)).toBe(12);
    // 1470 wide gave 1166 px (8 frets); 710 px beside the panel and the result still shows 8.
    expect(fretRoom(710, 1470)).toBeGreaterThanOrEqual(8);
    // Where the width is there, nothing changes; a narrow window asks for nothing.
    expect(fretRoom(1585, 1889)).toBe(12);
    expect(fretRoom(660, 1000)).toBe(fretRoom(660));
    for (const [width, across] of [[710, 1470], [847, 1889], [719, 2560], [1423, 3840]] as const) {
      const frets = fretRoom(width, across);
      // Never more than the shape rule fits at the least spacing: each fret twice as long as the strings are apart.
      expect(frets * 2 * 26 + 126, `${width} in ${across}`).toBeLessThanOrEqual(width);
      const neck = bareNeck(6, 0, frets);
      const size = drawingSize(neck, width, 1449, true);
      expect(neckBox(neck, size).h / 6, `${width} in ${across}`).toBeGreaterThanOrEqual(26);
    }
  });

  it("gives the neck the room that is left of the window and not its share of it, never above 46 px between the strings nor below 26", () => {
    const neck = bareNeck(6, 3, 9);
    // 510 high with the rest of the first screen taking 290: the least.
    expect(drawingSize(neck, 660, 510, false, 220).height).toBe(26 * 6 + 64);
    // A room under the least is the least; one over the most is the most (or the shape).
    expect(drawingSize(neck, 660, 510, false, 100).height).toBe(26 * 6 + 64);
    expect(drawingSize(neck, 660, 1449, false, 1000).height).toBeLessThanOrEqual(46 * 6 + 64);
    // The room is the height of the drawing, margins included.
    expect(drawingSize(neck, 840, 820, false, 290).height).toBeLessThanOrEqual(290);
    expect(drawingSize(neck, 840, 820, false, 290).height).toBeGreaterThan(drawingSize(neck, 840, 820, false, 250).height);
  });

  it("never lets the strings come closer than 26 px (CX-03), nor wider than 46", () => {
    for (const height of [300, 390, 600, 820]) {
      const neck = bareNeck(6, 3, 9);
      const size = drawingSize(neck, 880, height);
      expect((size.height - 64) / 6, `${height} high`).toBeGreaterThanOrEqual(26);
      expect((size.height - 64) / 6, `${height} high`).toBeLessThanOrEqual(46);
    }
  });

  it("is as wide as the neck needs: the width of the board, and more where the frets would be too narrow for a marker", () => {
    expect(drawingSize(bareNeck(6, 3, 9), 880, 820).width).toBe(880);
    const whole = bareNeck(6, 0, 24);
    expect(drawingSize(whole, 880, 820).width).toBe(neckSize(whole, 880).width);
    expect(drawingSize(whole, 880, 820).width).toBeGreaterThan(880);
  });

  it("lies upright in a narrow window: the strings fit the width, the neck keeps its share of the height", () => {
    for (const [width, height] of [[342, 844], [390, 844], [600, 900]] as const) {
      const neck = bareNeck(6, 3, 9, "vertical");
      const size = drawingSize(neck, width, height);
      expect(size.width, `${width} wide`).toBeLessThanOrEqual(Math.max(width, 46 * 6 + 64));
      expect((size.width - 64) / 6).toBeGreaterThanOrEqual(46);
      expect(size.height, `${height} high`).toBeGreaterThanOrEqual(0.55 * height);
    }
  });
});
