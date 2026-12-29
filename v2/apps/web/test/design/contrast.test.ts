import type { MarkerColorKey } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { color, contrastRatio, markerInk, minimumTextContrast, type Color } from "../../src/design";
import { EVERY_KEY } from "./keys";

describe("contrastRatio", () => {
  it("is the WCAG ratio, in either order", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#e0338a", "#e0338a")).toBe(1);
    // #767676 is the well-known lightest grey that passes 4.5 on white.
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
  });

  it("asks 4.5 of text, 3 from 24 px", () => {
    expect(minimumTextContrast(23.9)).toBe(4.5);
    expect(minimumTextContrast(24)).toBe(3);
  });
});

/** Smallest size, in pixels, a label is ever printed at on a spot ink (the neck enforces it, test/neck). */
const SPOT_LABEL_PX = 24;

describe("text on ink", () => {
  it.each(EVERY_KEY)("the label of %s passes on its fill", (key: MarkerColorKey) => {
    const ink = markerInk(key);
    expect(contrastRatio(color[ink.label], color[ink.fill])).toBeGreaterThanOrEqual(minimumTextContrast(SPOT_LABEL_PX));
  });

  // Every other pair of text and ground the design prints, at its smallest size.
  const pairs: [name: string, text: Color, ground: Color, px: number][] = [
    ["headlines, body text, context labels, fret numbers", color.ink, color.paper, 13],
    ["reversed labels, solid buttons, the tr badge", color.paper, color.ink, 13],
    ["labels of the pattern just left, disabled controls", color.faded, color.paper, 13],
    ["text on a hovered control", color.ink, color.quiet, 13],
  ];
  it.each(pairs)("%s", (_name, text, ground, px) => {
    expect(contrastRatio(text, ground)).toBeGreaterThanOrEqual(minimumTextContrast(px));
  });
});

describe("marker boundaries on newsprint", () => {
  it("cyan, yellow and paper cannot carry an edge alone, which is why every disc has an ink outline", () => {
    for (const fill of [color.cyan, color.yellow, color.paper]) expect(contrastRatio(fill, color.paper)).toBeLessThan(3);
  });

  it("the outline passes 3:1 against the paper outside it", () => {
    expect(contrastRatio(color.ink, color.paper)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(color.faded, color.paper), "the dimmed tier").toBeGreaterThanOrEqual(3);
  });

  it.each(EVERY_KEY)("the edge of %s is visible from the inside too, or the fill itself is ink", (key: MarkerColorKey) => {
    const fill = markerInk(key).fill;
    if (fill !== "ink") expect(contrastRatio(color.ink, color[fill])).toBeGreaterThanOrEqual(3);
  });
});
