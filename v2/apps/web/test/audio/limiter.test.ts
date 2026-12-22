import { describe, expect, it } from "vitest";
import { LIMITER_CEILING, LIMITER_KNEE, LIMITER_RANGE, limit, limiterCurve } from "../../src/audio/sink";

describe("the master limiter", () => {
  it("passes everything up to the knee unchanged", () => {
    expect(LIMITER_KNEE).toBeGreaterThanOrEqual(0.7);
    for (let x = -LIMITER_KNEE; x <= LIMITER_KNEE; x += 0.01) expect(limit(x)).toBe(x);
  });

  it("is odd, never decreases, and stays at or under its ceiling, below 0 dBFS, for any input", () => {
    expect(LIMITER_CEILING).toBeLessThan(1);
    let prev = -Infinity;
    for (let x = -20; x <= 20; x += 0.001) {
      const y = limit(x);
      expect(y).toBeGreaterThanOrEqual(prev);
      expect(Math.abs(y)).toBeLessThanOrEqual(LIMITER_CEILING);
      expect(limit(-x)).toBeCloseTo(-y, 12);
      prev = y;
    }
    expect(limit(1e9)).toBeLessThan(1);
    expect(limit(Number.POSITIVE_INFINITY)).toBeLessThanOrEqual(LIMITER_CEILING);
  });

  it("bends smoothly at the knee: the slope is 1 there and falls to near 0 well above it", () => {
    const slope = (x: number): number => (limit(x + 1e-6) - limit(x - 1e-6)) / 2e-6;
    expect(slope(LIMITER_KNEE + 1e-5)).toBeCloseTo(1, 3);
    expect(slope(LIMITER_RANGE)).toBeLessThan(1e-3);
  });

  it("builds a WaveShaper curve over inputs scaled by 1 / LIMITER_RANGE: linear (exact to float32) below the knee, odd, ending under the ceiling", () => {
    const curve = limiterCurve();
    const n = curve.length;
    expect(n % 2).toBe(1);
    expect(curve[(n - 1) / 2]).toBe(0);
    for (let i = 0; i < n; i++) {
      const x = LIMITER_RANGE * (-1 + (2 * i) / (n - 1));
      const y = curve[i] as number;
      expect((curve[n - 1 - i] as number) + y).toBe(0);
      if (Math.abs(x) <= LIMITER_KNEE) expect(Math.abs(y - x)).toBeLessThan(1e-6);
      expect(Math.abs(y)).toBeLessThanOrEqual(LIMITER_CEILING);
    }
  });
});
