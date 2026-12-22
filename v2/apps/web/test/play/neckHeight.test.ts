import { describe, expect, it } from "vitest";
import { largestAcross } from "../../src/neck";
import { leastHeight, mostHeight, neckHeight } from "../../src/neck";
import { bareNeck } from "../neck/support/frames";

describe("the height of the neck on Play", () => {
  it("is the room there is where that is less than the shape allows", () => {
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 300, false)).toBe(300);
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 330, true)).toBe(330);
  });

  it("is never higher than the board of a fretboard allows: 4 to 1, and 3 to 1 in Stage, where the strings are not already at their widest", () => {
    const neck = bareNeck(6, 0, 8);
    const width = 900;
    const screen = neckHeight(neck, width, 1100, false);
    const stage = neckHeight(neck, width, 1100, true);
    expect(screen).toBeLessThan(mostHeight(6));
    expect(stage).toBeGreaterThan(screen);
    expect(screen).toBeLessThanOrEqual(largestAcross(neck, width, "screen"));
    expect(stage).toBeLessThanOrEqual(largestAcross(neck, width, "stage"));
    expect(screen).toBeGreaterThanOrEqual(largestAcross(neck, width, "screen") - 60);
  });

  it("puts the strings at most 46 px apart (CX-03): 340 for six strings, however much room there is", () => {
    expect(mostHeight(6)).toBe(340);
    expect(mostHeight(7)).toBe(386);
    for (const width of [1148, 1408, 1857, 2528]) expect(neckHeight(bareNeck(6, 0, 8), width, 5000, false), String(width)).toBe(340);
    expect(neckHeight(bareNeck(7, 0, 8), 2000, 5000, false)).toBe(386);
  });

  it("does not cap Stage at 46 px between the strings: it keeps the height its own 3 to 1 shape gives (CX-03 is for the normal view)", () => {
    const neck = bareNeck(6, 0, 8);
    expect(neckHeight(neck, 1857, 5000, true)).toBeGreaterThan(mostHeight(6));
    expect(neckHeight(neck, 1857, 5000, true)).toBeLessThanOrEqual(largestAcross(neck, 1857, "stage"));
    // And never more than the room.
    expect(neckHeight(neck, 1857, 400, true)).toBe(400);
    expect(neckHeight(neck, 1857, 5000, false)).toBe(mostHeight(6));
  });

  it("puts the strings at least 26 px apart (CX-03): 220 for six strings, 246 for seven", () => {
    expect(leastHeight(6)).toBe(220);
    expect(leastHeight(7)).toBe(246);
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 100, false)).toBe(220);
    expect(neckHeight(bareNeck(6, 0, 8), 1180, 250, false)).toBe(250);
  });

  it("is the same whether the camera has the nut in view or not, and wherever the window of frets is: one height for the whole piece", () => {
    const heights = new Set<number>();
    // The camera's window is 10 frets, wider where notes sounding together need it: the height is worked out for 10.
    for (const [lo, hi] of [[0, 8], [0, 5], [9, 17], [12, 20], [3, 11], [0, 10], [2, 14], [0, 15]] as const) {
      for (const hand of ["right", "left"] as const) heights.add(neckHeight(bareNeck(6, lo, hi, "horizontal", hand), 1000, 1300, false));
    }
    expect([...heights]).toHaveLength(1);
    const stage = new Set<number>();
    for (const [lo, hi] of [[0, 8], [9, 17]] as const) stage.add(neckHeight(bareNeck(6, lo, hi), 1000, 1300, true));
    expect([...stage]).toHaveLength(1);
  });

  it("keeps the markers their size where the shape would make the neck lower: a window too low or too narrow for it", () => {
    for (const strings of [6, 7]) {
      const neck = bareNeck(strings, 0, 8);
      expect(neckHeight(neck, 1180, 100, false)).toBe(leastHeight(strings));
      expect(neckHeight(neck, 600, 1000, false)).toBeGreaterThanOrEqual(leastHeight(strings));
    }
    expect(leastHeight(7)).toBeGreaterThan(leastHeight(6));
  });

  it("keeps the 10 frets of the camera at 4 to 1 and each fret twice as long as the strings are apart, at any width", () => {
    for (const width of [820, 900, 1000, 1100]) {
      const height = neckHeight(bareNeck(6, 0, 10), width, 5000, false);
      const board = height - 64;
      expect(width / board, String(width)).toBeGreaterThanOrEqual(4);
      expect(width / board, String(width)).toBeLessThan(4.03);
      expect(width / 12 / (board / 6), String(width)).toBeGreaterThanOrEqual(2);
    }
  });

  it("is higher for seven strings than for six", () => {
    expect(neckHeight(bareNeck(7, 0, 8), 1889, 1200, false)).toBeGreaterThan(neckHeight(bareNeck(6, 0, 8), 1889, 1200, false));
  });
});
