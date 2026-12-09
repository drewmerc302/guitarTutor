import { describe, expect, it } from "vitest";
import { FC_SEED, fcParams, rng } from "../src/index";

describe("rng", () => {
  it("gives the same sequence for the same seed", () => {
    const a = rng(42);
    const b = rng(42);
    expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
  });
  it("differs across seeds", () => {
    const a = rng(1);
    const b = rng(2);
    expect(Array.from({ length: 5 }, () => a.next())).not.toEqual(Array.from({ length: 5 }, () => b.next()));
  });
  it("next is in [0,1), int is inclusive in range, pick picks members", () => {
    const r = rng(7);
    for (let i = 0; i < 500; i++) {
      const n = r.next();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      const k = r.int(3, 6);
      expect(Number.isInteger(k) && k >= 3 && k <= 6).toBe(true);
    }
    const seen = new Set(Array.from({ length: 200 }, () => r.int(3, 6)));
    expect(seen.size).toBe(4);
    expect(["a", "b", "c"]).toContain(r.pick(["a", "b", "c"]));
  });
  it("pick throws on an empty array", () => {
    expect(() => rng(1).pick([])).toThrow();
  });
});

describe("fcParams", () => {
  it("uses the fixed seed and 1000 runs", () => {
    expect(typeof FC_SEED).toBe("number");
    expect(fcParams).toEqual({ seed: FC_SEED, numRuns: 1000 });
  });
});
