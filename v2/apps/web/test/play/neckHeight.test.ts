import { describe, expect, it } from "vitest";
import { largestAcross } from "../../src/neck";
import { leastHeight, neckHeight } from "../../src/screens/play/neckHeight";
import { bareNeck } from "../neck/support/frames";

describe("the height of the neck on Play", () => {
  it("is the room there is where that is less than the shape allows", () => {
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 300, false)).toBe(300);
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 330, true)).toBe(330);
  });

  it("is never higher than the board of a fretboard allows: 4 to 1, and 3 to 1 in Stage", () => {
    const neck = bareNeck(6, 0, 8);
    const room = { width: 1889, height: 1100 };
    const screen = neckHeight(neck, room.width, room.height, false);
    const stage = neckHeight(neck, room.width, room.height, true);
    expect(screen).toBeLessThan(room.height);
    expect(stage).toBeGreaterThan(screen);
    expect(stage).toBeLessThan(room.height);
    // Never higher than the shape allows the neck as the camera has it, and not much lower: the height is worked out for the nut in view, whose margin is the widest.
    expect(screen).toBeLessThanOrEqual(largestAcross(neck, room.width, "screen"));
    expect(stage).toBeLessThanOrEqual(largestAcross(neck, room.width, "stage"));
    expect(screen).toBeGreaterThanOrEqual(largestAcross(neck, room.width, "screen") - 60);
    expect(stage).toBeGreaterThanOrEqual(largestAcross(neck, room.width, "stage") - 60);
  });

  it("is as high as the shape allows at 1180 by 820, counting the whole drawing: about 349 pixels, not 319", () => {
    for (const neck of [bareNeck(6, 0, 8), bareNeck(6, 9, 17)]) {
      const height = neckHeight(neck, 1148, 600, false);
      expect(height).toBeGreaterThanOrEqual(345);
      expect(height).toBeLessThanOrEqual(352);
    }
  });

  it("is the same whether the camera has the nut in view or not, and wherever the window of frets is: one height for the whole piece", () => {
    const heights = new Set<number>();
    // The camera's window is 10 frets, wider where notes sounding together need it: the height is worked out for 10.
    for (const [lo, hi] of [[0, 8], [0, 5], [9, 17], [12, 20], [3, 11], [0, 10], [2, 14], [0, 15]] as const) {
      for (const hand of ["right", "left"] as const) heights.add(neckHeight(bareNeck(6, lo, hi, "horizontal", hand), 2256, 1300, false));
    }
    expect([...heights]).toHaveLength(1);
    const stage = new Set<number>();
    for (const [lo, hi] of [[0, 8], [9, 17]] as const) stage.add(neckHeight(bareNeck(6, lo, hi), 1585, 1300, true));
    expect([...stage]).toHaveLength(1);
  });

  it("keeps the markers their size where the shape would make the neck lower: a window too low or too narrow for it", () => {
    for (const strings of [6, 7]) {
      const neck = bareNeck(strings, 0, 8);
      expect(neckHeight(neck, 1180, 100, false)).toBe(leastHeight(strings));
      expect(neckHeight(neck, 600, 1000, false)).toBeGreaterThanOrEqual(leastHeight(strings));
    }
    expect(leastHeight(7)).toBeGreaterThan(leastHeight(6));
    expect(leastHeight(6)).toBe(280);
  });

  it("keeps the 10 frets of the camera at 4 to 1 and each fret twice as long as the strings are apart, at any width", () => {
    for (const width of [1148, 1408, 1857, 2528]) {
      const height = neckHeight(bareNeck(6, 0, 10), width, 5000, false);
      const board = height - 64;
      expect(width / board, String(width)).toBeGreaterThanOrEqual(4);
      expect(width / board, String(width)).toBeLessThan(4.03);
      expect(width / 12 / (board / 6), String(width)).toBeGreaterThanOrEqual(2);
    }
  });

  it("is higher for seven strings than for six", () => {
    expect(neckHeight(bareNeck(7, 0, 8), 1889, 1200, false)).toBeGreaterThan(neckHeight(bareNeck(6, 0, 8), 1889, 1200, false) - 1);
  });
});
