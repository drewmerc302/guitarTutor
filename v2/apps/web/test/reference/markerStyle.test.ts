import type { MarkerKind, MarkerShape, MarkerTier } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { markerStyle, styleSignature } from "../../src/reference/markerStyle";

type Case = [name: string, kind: MarkerKind, tier: MarkerTier | undefined, shape: MarkerShape];

const CASES: Case[] = [
  ["context", "context", "current", "circle"],
  ["dimmed context", "context", "dimmed", "circle"],
  ["visiting", "visiting", "current", "circle"],
  ["upcoming next", "upcoming", undefined, "ring"],
  ["upcoming later", "upcoming", undefined, "dot"],
  ["active", "active", undefined, "circle"],
  ["bend origin", "bend-origin", undefined, "ring"],
  ["bend ghost", "bend-ghost", undefined, "circle"],
];

describe("markerStyle", () => {
  it("draws every kind and tier differently, so nothing is told apart by colour alone", () => {
    const signatures = CASES.map(([, kind, tier, shape]) => styleSignature(markerStyle(kind, tier, shape)));
    expect(new Set(signatures).size).toBe(CASES.length);
  });

  it("is a pure function of its inputs", () => {
    for (const [, kind, tier, shape] of CASES) {
      expect(markerStyle(kind, tier, shape)).toEqual(markerStyle(kind, tier, shape));
    }
  });

  it("greys the dimmed tier and visiting markers", () => {
    expect(markerStyle("context", "dimmed", "circle").grey).toBe(true);
    expect(markerStyle("visiting", "current", "circle").grey).toBe(true);
    expect(markerStyle("context", "current", "circle").grey).toBe(false);
  });

  it("fills the active marker solid and leaves the upcoming ring hollow", () => {
    const active = markerStyle("active", undefined, "circle");
    expect(active.fill).toBe("solid");
    expect(active.grey).toBe(false);
    expect(markerStyle("upcoming", undefined, "ring").fill).toBe("none");
  });

  it("makes the rest-of-bar lookahead dot small and grey", () => {
    const dot = markerStyle("upcoming", undefined, "dot");
    expect(dot.grey).toBe(true);
    expect(dot.scale).toBeLessThan(0.5);
  });

  it("marks the bend origin with a double ring and the bend ghost with a dotted outline", () => {
    expect(markerStyle("bend-origin", undefined, "ring").outline).toBe("double");
    expect(markerStyle("bend-ghost", undefined, "circle").outline).toBe("dotted");
  });
});
