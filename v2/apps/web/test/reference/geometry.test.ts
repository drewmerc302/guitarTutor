import type { MarkerVM, NeckVM } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import {
  fmt,
  inZOrder,
  innerBox,
  labelFontSize,
  markerRadius,
  neckPadding,
  pointsAttr,
  ribbonLineY,
  stringPath,
  toPx,
} from "../../src/reference/geometry";

describe("fmt", () => {
  it("rounds to two decimals", () => {
    expect(fmt(1.23456)).toBe(1.23);
    expect(fmt(2)).toBe(2);
    expect(fmt(-3.456)).toBe(-3.46);
  });

  it("never returns negative zero", () => {
    expect(Object.is(fmt(-0.001), 0)).toBe(true);
    expect(Object.is(fmt(-0), 0)).toBe(true);
  });
});

describe("innerBox and toPx", () => {
  it("removes the padding from the size", () => {
    expect(innerBox({ width: 100, height: 50 }, { left: 10, right: 20, top: 5, bottom: 15 })).toEqual({
      x: 10,
      y: 5,
      w: 70,
      h: 30,
    });
  });

  it("never produces a negative extent", () => {
    const b = innerBox({ width: 10, height: 10 }, { left: 20, right: 20, top: 20, bottom: 20 });
    expect(b.w).toBe(0);
    expect(b.h).toBe(0);
  });

  it("maps the unit box into the inner box", () => {
    const box = { x: 10, y: 5, w: 70, h: 30 };
    expect(toPx({ x: 0, y: 0 }, box)).toEqual({ x: 10, y: 5 });
    expect(toPx({ x: 1, y: 1 }, box)).toEqual({ x: 80, y: 35 });
    expect(toPx({ x: 0.5, y: 0.25 }, box)).toEqual({ x: 45, y: 12.5 });
  });

  it("leaves room for fret numbers on the cross-neck edge that carries them", () => {
    const h = neckPadding("horizontal", "right");
    const [right, left] = [neckPadding("vertical", "right"), neckPadding("vertical", "left")];
    expect(h.bottom).toBeGreaterThan(h.top);
    // Beside the lowest string.
    expect(right.left).toBeGreaterThan(right.right);
    expect(left.right).toBeGreaterThan(left.left);
  });
});

describe("markerRadius", () => {
  const wires = (xs: number[], axis: "x" | "y"): NeckVM["fretWires"] =>
    xs.map((u, i) => ({
      fret: i + 1,
      line: axis === "x" ? { from: { x: u, y: 0 }, to: { x: u, y: 1 } } : { from: { x: 0, y: u }, to: { x: 1, y: u } },
    }));
  const box = { x: 0, y: 0, w: 600, h: 120 };

  it("is 0.42 of the string spacing when the frets are roomy", () => {
    const neck = { orientation: "horizontal" as const, strings: 6, fretWires: wires([0, 0.2, 0.4], "x") };
    expect(markerRadius(neck, box)).toBeCloseTo(0.42 * 20, 5);
  });

  it("shrinks to fit the narrowest fret space but never below 4 px", () => {
    const tight = { orientation: "horizontal" as const, strings: 6, fretWires: wires([0, 0.01], "x") };
    expect(markerRadius(tight, box)).toBe(4);
    const mid = { orientation: "horizontal" as const, strings: 6, fretWires: wires([0, 0.03], "x") };
    expect(markerRadius(mid, box)).toBeCloseTo(0.42 * 18, 5);
  });

  it("never exceeds 18 px", () => {
    const neck = { orientation: "horizontal" as const, strings: 2, fretWires: wires([0, 0.5], "x") };
    expect(markerRadius(neck, { x: 0, y: 0, w: 600, h: 600 })).toBe(18);
  });

  it("measures string spacing across the width of a vertical neck", () => {
    const neck = { orientation: "vertical" as const, strings: 6, fretWires: wires([0, 0.5], "y") };
    expect(markerRadius(neck, { x: 0, y: 0, w: 120, h: 600 })).toBeCloseTo(0.42 * 20, 5);
  });
});

describe("stringPath", () => {
  const box = { x: 10, y: 10, w: 100, h: 50 };
  const line = { from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 } };

  it("is the two end points for a straight string", () => {
    expect(stringPath(line, undefined, box)).toEqual([
      { x: 10, y: 35 },
      { x: 110, y: 35 },
    ]);
  });

  it("runs through the deflection point for a bent string", () => {
    const path = stringPath(line, { x: 0.5, y: 0.7 }, box);
    expect(path).toEqual([
      { x: 10, y: 35 },
      { x: 60, y: 45 },
      { x: 110, y: 35 },
    ]);
  });
});

describe("pointsAttr", () => {
  it("joins points as x,y pairs", () => {
    expect(
      pointsAttr([
        { x: 1, y: 2 },
        { x: 3.5, y: 4 },
      ]),
    ).toBe("1,2 3.5,4");
  });
});

describe("ribbonLineY", () => {
  const box = { x: 0, y: 10, w: 100, h: 100 };

  it("puts string 1 on top and the last string at the bottom", () => {
    expect(ribbonLineY(1, 6, box)).toBe(10);
    expect(ribbonLineY(6, 6, box)).toBe(110);
    expect(ribbonLineY(3, 5, box)).toBe(60);
  });

  it("is strictly increasing with the string number", () => {
    for (let s = 1; s < 7; s++) expect(ribbonLineY(s + 1, 7, box)).toBeGreaterThan(ribbonLineY(s, 7, box));
  });

  it("centres a single line", () => {
    expect(ribbonLineY(1, 1, box)).toBe(60);
  });
});

describe("labelFontSize", () => {
  // Bold sans-serif text is about 0.62 em per character wide.
  const width = (font: number, chars: number): number => 0.62 * font * chars;

  it("fits a 3-character label inside its disc at every marker size", () => {
    for (const radius of [8, 10, 12, 15, 18]) {
      for (const scale of [0.75, 0.8, 1, 1.1]) {
        const font = labelFontSize(radius, scale, 3);
        expect(width(font, 3), `radius ${radius} scale ${scale}`).toBeLessThanOrEqual(2 * radius * scale);
      }
    }
  });

  it("is never larger for more characters, and never below a readable size", () => {
    for (const radius of [8, 12, 18]) {
      expect(labelFontSize(radius, 1, 3)).toBeLessThanOrEqual(labelFontSize(radius, 1, 2));
      expect(labelFontSize(radius, 1, 2)).toBeLessThanOrEqual(labelFontSize(radius, 1, 1));
      expect(labelFontSize(radius, 0.8, 3)).toBeGreaterThanOrEqual(6);
    }
  });
});

describe("inZOrder", () => {
  const marker = (key: string, z: number): MarkerVM => ({ key, z }) as MarkerVM;

  it("returns the same array when the markers are already in ascending z", () => {
    const ordered = [marker("a", 0), marker("b", 10), marker("c", 10), marker("d", 40)];
    expect(inZOrder(ordered)).toBe(ordered);
  });

  it("sorts a copy, stably, when they are not, and leaves the input alone", () => {
    const input = [marker("a", 40), marker("b", 35), marker("c", 40), marker("d", 35)];
    const out = inZOrder(input);
    expect(out).not.toBe(input);
    expect(out.map((m) => m.key)).toEqual(["b", "d", "a", "c"]);
    expect(input.map((m) => m.key)).toEqual(["a", "b", "c", "d"]);
  });

  it("handles no markers", () => {
    const none: MarkerVM[] = [];
    expect(inZOrder(none)).toBe(none);
  });
});
