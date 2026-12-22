import { describe, expect, it } from "vitest";
import { uiScale } from "../../src/design";

describe("the UI scale S (CX-09)", () => {
  it("is the smaller of width / 1200 and height / 830, between 1 and 1.8, rounded down to 0.01", () => {
    const cases: [number, number, number][] = [
      [1000, 510, 1],
      [744, 1000, 1],
      [1194, 690, 1],
      [1470, 830, 1],
      [1920, 1460, 1.6],
      [2560, 1440, 1.73],
      [3840, 1460, 1.75],
      [3840, 3000, 1.8],
      [1300, 900, 1.08],
      [1250, 2000, 1.04],
    ];
    for (const [w, h, s] of cases) expect([w, h, uiScale(w, h)]).toEqual([w, h, s]);
  });

  it("is 1 at 1470 x 830 and below, and never above 1.8", () => {
    expect(uiScale(1200, 830)).toBe(1);
    expect(uiScale(320, 200)).toBe(1);
    expect(uiScale(10000, 10000)).toBe(1.8);
  });
});
