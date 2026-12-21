import { describe, expect, it } from "vitest";
import { PULSE_FROM, PULSE_MS, linkCue, pulseScale } from "../../src/neck/cues";

describe("pulseScale", () => {
  it("runs from 1.15 to 1 over 120 ms of wall-clock time and stays there", () => {
    expect([PULSE_FROM, PULSE_MS]).toEqual([1.15, 120]);
    expect(pulseScale(1000, 1000)).toBeCloseTo(1.15, 5);
    const steps = [0, 20, 40, 60, 80, 100, 119, 120].map((ms) => pulseScale(1000, 1000 + ms));
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1] as number);
    expect(pulseScale(1000, 1120)).toBe(1);
    expect(pulseScale(1000, 90_000)).toBe(1);
  });

  it("is off without a clock, and before a clock that ran backwards", () => {
    expect(pulseScale(undefined, undefined)).toBe(1);
    expect(pulseScale(1000, undefined)).toBe(1);
    expect(pulseScale(undefined, 1000)).toBe(1);
    expect(pulseScale(1000, 900)).toBeLessThanOrEqual(1.15);
  });
});

describe("linkCue", () => {
  const radii = { context: 18, active: 25 };
  const spacing = 64;
  const from = { x: 100, y: 200 };
  const to = { x: 236, y: 200 };

  it("draws a hammer-on and a pull-off as marked arcs above the string that stay clear of the next one", () => {
    for (const [via, label, a, b] of [
      ["hammer", "H", from, to],
      ["pull", "P", to, from],
    ] as const) {
      const cue = linkCue(a, b, via, radii, spacing);
      expect(cue.label).toBe(label);
      expect(cue.head).toBeNull();
      expect(cue.path).toContain("Q");
      expect(cue.labelAt.x).toBeCloseTo(168, 0);
      expect(cue.labelAt.y).toBeLessThan(200);
      // The next string's discs reach to within a context radius of its line.
      expect(cue.labelAt.y).toBeGreaterThan(200 - spacing + radii.context);
      // It starts outside the disc it leaves.
      const [sx, sy] = (/^M([-\d.]+),([-\d.]+)/.exec(cue.path) ?? []).slice(1).map(Number) as [number, number];
      expect(Math.hypot(sx - a.x, sy - a.y)).toBeGreaterThanOrEqual(radii.context);
    }
  });

  it("draws a slide as a straight arrow that stops at the edge of the marker", () => {
    const cue = linkCue(from, to, "slide", radii, spacing);
    expect(cue.label).toBeNull();
    expect(cue.path).not.toContain("Q");
    const tip = (cue.head ?? "").split(" ")[0]?.split(",").map(Number) as [number, number];
    expect(to.x - tip[0]).toBeGreaterThanOrEqual(radii.active);
    expect(tip[1]).toBe(200);
  });

  it("survives two notes in the same place", () => {
    for (const via of ["hammer", "pull", "slide"] as const) expect(linkCue(from, from, via, radii, spacing).path).not.toMatch(/NaN|Infinity/);
  });
});
