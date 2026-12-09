import fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { AudioEvent, AudioSources, LoopRange } from "@gt/contracts";
import { resolveMetronome } from "@gt/generators";
import { fcParams, listFixtures } from "@gt/testkit";
import { ticksToSeconds } from "@gt/timeline";
import { planWindow } from "../src/index.js";
import { backingPlan, horizon, isTimeSorted, prepare } from "./helpers.js";

const pieces = listFixtures().map((name) => prepare(name));

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("expected a value");
  return v;
}

function plan(sources: AudioSources, cuts: readonly number[]): AudioEvent[] {
  const out: AudioEvent[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) out.push(...planWindow(sources, must(cuts[i]), must(cuts[i + 1])));
  return out;
}

describe("AP-1 consecutive windows", () => {
  test("AP-1 the union of events from consecutive windows equals the events of one large window (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: pieces.length - 1 }),
        fc.double({ min: 0.25, max: 1, noNaN: true }),
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 12 }),
        fc.option(fc.tuple(fc.nat(30), fc.nat(30)), { nil: undefined }),
        fc.constantFrom(1, 2, 3, 4),
        fc.integer({ min: 50, max: 75 }),
        fc.integer({ min: 0, max: 2 }),
        (which, speed, fractions, barPick, subdivision, swing, countInBars) => {
          const p = must(pieces[which]);
          const bars = p.timeline.bars;
          let loop: LoopRange | undefined;
          if (barPick !== undefined && bars.length > 0) {
            const i = barPick[0] % bars.length;
            const j = i + (barPick[1] % (bars.length - i));
            loop = { a: must(bars[i]).startTick, b: must(bars[j]).endTick };
          }
          const sources: AudioSources = {
            timeline: p.timeline,
            metronome: resolveMetronome({ subdivision, swing, countInBars }),
            backing: backingPlan(),
            speed,
            ...(loop === undefined ? {} : { loop }),
          };
          const lo = -3;
          let hi = horizon(p.timeline, speed);
          if (loop !== undefined) {
            const a = ticksToSeconds(p.timeline.tempo, loop.a) / speed;
            const b = ticksToSeconds(p.timeline.tempo, loop.b) / speed;
            hi = b + 3 * (b - a) + 0.5;
          }
          const cuts = [...fractions].sort((x, y) => x - y).map((f) => lo + f * (hi - lo));
          const all = [lo, ...cuts, hi];
          const whole = planWindow(sources, lo, hi);
          const parts = plan(sources, all);
          expect(parts).toEqual(whole);
          expect(isTimeSorted(whole)).toBe(true);
          for (let i = 0; i + 1 < all.length; i++) {
            for (const e of planWindow(sources, must(all[i]), must(all[i + 1]))) {
              expect(e.time).toBeGreaterThanOrEqual(must(all[i]));
              expect(e.time).toBeLessThan(must(all[i + 1]));
            }
          }
        },
      ),
      fcParams,
    );
  });

  test("AP-1 windows cut exactly on event times neither drop nor duplicate", () => {
    for (const p of pieces) {
      for (const speed of [1, 0.5]) {
        const sources: AudioSources = {
          timeline: p.timeline,
          metronome: resolveMetronome({ subdivision: 2, swing: 60 }),
          backing: backingPlan(),
          speed,
        };
        const hi = horizon(p.timeline, speed);
        const whole = planWindow(sources, -3, hi);
        expect(whole.length).toBeGreaterThan(0);
        expect(whole.some((e) => e.voice === "comping")).toBe(true);
        const times = [...new Set(whole.map((e) => e.time))];
        const cuts = [-3, ...times.filter((_, i) => i % 5 === 0), hi];
        expect(plan(sources, cuts), `${p.name} at speed ${speed}`).toEqual(whole);
      }
    }
  });

  test("AP-1 an empty or reversed window plans nothing, and the inputs are not mutated", () => {
    const p = must(pieces[0]);
    const sources: AudioSources = {
      timeline: p.timeline,
      metronome: resolveMetronome({}),
      backing: backingPlan(),
      speed: 0.5,
    };
    const before = JSON.stringify(sources);
    expect(planWindow(sources, 1, 1)).toEqual([]);
    expect(planWindow(sources, 2, 1)).toEqual([]);
    expect(planWindow(sources, Number.NaN, 1)).toEqual([]);
    planWindow(sources, -3, horizon(p.timeline, 0.5));
    expect(JSON.stringify(sources)).toBe(before);
  });
});
