import { describe, expect, it } from "vitest";
import { neckSize } from "../../src/neck";
import { drawingSize, NECK_SHARE } from "../../src/screens/explore/size";
import { bareNeck } from "../neck/support/frames";

describe("the size of the neck in Explore", () => {
  it("takes at least 55% of the window's height, at stand sizes and above", () => {
    expect(NECK_SHARE).toBeGreaterThanOrEqual(0.55);
    for (const height of [600, 700, 820, 1080, 1440]) {
      for (const strings of [6, 7]) {
        const neck = bareNeck(strings, 3, 9);
        expect(drawingSize(neck, 880, height).height, `${height} high, ${strings} strings`).toBeGreaterThanOrEqual(0.55 * height);
      }
    }
  });

  it("never lets the strings come closer than a 28 pixel marker needs", () => {
    for (const height of [300, 390, 600, 820]) {
      const neck = bareNeck(6, 3, 9);
      const size = drawingSize(neck, 880, height);
      expect((size.height - 64) / 6, `${height} high`).toBeGreaterThanOrEqual(46);
    }
  });

  it("is as wide as the neck needs: the width of the board, and more where the frets would be too narrow for a marker", () => {
    expect(drawingSize(bareNeck(6, 3, 9), 880, 820).width).toBe(880);
    const whole = bareNeck(6, 0, 24);
    expect(drawingSize(whole, 880, 820).width).toBe(neckSize(whole, 880).width);
    expect(drawingSize(whole, 880, 820).width).toBeGreaterThan(880);
  });
});
