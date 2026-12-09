import { describe, expect, test } from "vitest";
import fc from "fast-check";
import type { FrameOptions, Lookahead } from "@gt/contracts";
import { fcParams, listFixtures } from "@gt/testkit";
import { frameAt } from "../../src/frame/index.js";
import { prepare } from "./helpers.js";

const pieces = listFixtures().map(prepare);
const LOOKAHEADS: readonly Lookahead[] = ["off", "next", "bar"];

describe("frameAt properties", () => {
  test("FR-9 frameAt is pure (same inputs, deeply equal output) and total over [0, end]", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: pieces.length - 1 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.boolean(),
        fc.constantFrom(...LOOKAHEADS),
        fc.boolean(),
        (which, where, whole, lookahead, looped) => {
          const p = pieces[which];
          if (p === undefined) throw new Error("no piece");
          const end = p.timeline.endTick;
          const raw = where * end;
          const tick = whole ? Math.round(raw) : raw;
          const opts: FrameOptions = looped
            ? { lookahead, loop: { a: 0, b: p.timeline.bars[0]?.endTick ?? end } }
            : { lookahead };
          const a = frameAt(p.timeline, p.track, p.resolved, tick, opts);
          const b = frameAt(p.timeline, p.track, p.resolved, tick, opts);
          expect(b).toEqual(a);
          expect(Object.isFrozen(a)).toBe(true);
          expect(Object.isFrozen(a.active)).toBe(true);
          expect(a.tick).toBe(tick);
          for (const m of a.active) {
            expect(m.progress).toBeGreaterThanOrEqual(0);
            expect(m.progress).toBeLessThan(1);
            expect(Number.isFinite(m.pitchOffset)).toBe(true);
          }
        },
      ),
      fcParams,
    );
  });

  test("frameAt never mutates its inputs", () => {
    for (const p of pieces) {
      const before = JSON.stringify([p.timeline, p.track, p.resolved]);
      for (const t of p.frames) frameAt(p.timeline, p.track, p.resolved, t, { lookahead: "bar" });
      expect(JSON.stringify([p.timeline, p.track, p.resolved])).toBe(before);
    }
  });
});
