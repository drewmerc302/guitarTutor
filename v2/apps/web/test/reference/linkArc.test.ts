import { describe, expect, it } from "vitest";
import { LINK_ARC_MS, linkArcShape, linkArcVisible, trackFirstSeen } from "../../src/reference/linkArc";

describe("LINK_ARC_MS", () => {
  it("is the 120 ms of 02 section 5.2", () => {
    expect(LINK_ARC_MS).toBe(120);
  });
});

describe("linkArcVisible", () => {
  it("is always visible without a clock (static rendering)", () => {
    expect(linkArcVisible(undefined, undefined)).toBe(true);
    expect(linkArcVisible(1000, undefined)).toBe(true);
  });

  it("is visible for 120 ms from first sight and gone from then on", () => {
    expect(linkArcVisible(1000, 1000)).toBe(true);
    expect(linkArcVisible(1000, 1119)).toBe(true);
    expect(linkArcVisible(1000, 1120)).toBe(false);
    expect(linkArcVisible(1000, 5000)).toBe(false);
  });
});

describe("trackFirstSeen", () => {
  it("records the first time a key is seen and keeps it", () => {
    const seen = new Map<string, number>();
    trackFirstSeen(seen, ["a"], 100);
    trackFirstSeen(seen, ["a", "b"], 150);
    expect(seen.get("a")).toBe(100);
    expect(seen.get("b")).toBe(150);
  });

  it("forgets a key that is no longer linked, so it starts a new window when it returns", () => {
    const seen = new Map<string, number>();
    trackFirstSeen(seen, ["a"], 100);
    trackFirstSeen(seen, [], 200);
    expect(seen.has("a")).toBe(false);
    trackFirstSeen(seen, ["a"], 300);
    expect(seen.get("a")).toBe(300);
  });

  it("records nothing without a clock", () => {
    const seen = new Map<string, number>();
    trackFirstSeen(seen, ["a"], undefined);
    expect(seen.size).toBe(0);
  });
});

describe("linkArcShape", () => {
  const from = { x: 100, y: 50 };
  const to = { x: 160, y: 50 };

  it("labels a hammer-on H and a pull-off P, and a slide has a straight line and no label", () => {
    const hammer = linkArcShape(from, to, "hammer");
    const pull = linkArcShape(to, from, "pull");
    const slide = linkArcShape(from, to, "slide");
    expect(hammer.label).toBe("H");
    expect(pull.label).toBe("P");
    expect(slide.label).toBeNull();
    expect(hammer.straight).toBe(false);
    expect(pull.straight).toBe(false);
    expect(slide.straight).toBe(true);
  });

  it("draws the three kinds differently", () => {
    const paths = (["hammer", "pull", "slide"] as const).map((via) => linkArcShape(from, to, via).path);
    expect(new Set(paths).size).toBe(3);
  });

  it("starts at `from` and ends at `to`", () => {
    for (const via of ["hammer", "pull", "slide"] as const) {
      const { path } = linkArcShape(from, to, via);
      expect(path.startsWith("M100,50"), via).toBe(true);
      expect(path.endsWith("160,50"), via).toBe(true);
    }
  });

  it("puts the label away from the straight line between the two notes for an arc", () => {
    const { labelAt } = linkArcShape(from, to, "hammer");
    expect(labelAt.x).toBeCloseTo(130, 0);
    expect(Math.abs(labelAt.y - 50)).toBeGreaterThan(6);
  });

  it("is a pure function and copes with two identical points", () => {
    expect(linkArcShape(from, to, "hammer")).toEqual(linkArcShape(from, to, "hammer"));
    const same = linkArcShape(from, from, "hammer");
    expect(same.path).not.toContain("NaN");
    expect(Number.isFinite(same.labelAt.x) && Number.isFinite(same.labelAt.y)).toBe(true);
  });
});
