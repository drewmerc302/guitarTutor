import { describe, expect, test } from "vitest";
import { frameAt } from "../../src/frame/index.js";
import { prepare } from "./helpers.js";

/**
 * FR-12 by name in the suite. The real budget (median under 0.5 ms, p99
 * under 2 ms) is asserted by `pnpm --dir v2 bench` (scripts/bench.ts); this
 * test is a loose guard (median under 5 ms) that survives a busy CI machine
 * and coverage instrumentation.
 */
describe("frameAt performance", () => {
  test("FR-12 frameAt on the 12-bar blues is fast (loose guard; the bench script asserts the budget)", () => {
    const p = prepare("blues-12bar-bm");
    const n = 2000;
    const ticks = Array.from({ length: n }, (_, i) => (i * p.timeline.endTick) / n);
    for (const t of ticks) frameAt(p.timeline, p.track, p.resolved, t, { lookahead: "next" });
    const times = ticks.map((t) => {
      const start = performance.now();
      frameAt(p.timeline, p.track, p.resolved, t, { lookahead: "next" });
      return performance.now() - start;
    });
    times.sort((a, b) => a - b);
    const median = times[Math.floor(n / 2)] ?? Infinity;
    expect(median).toBeLessThan(5);
  });
});
