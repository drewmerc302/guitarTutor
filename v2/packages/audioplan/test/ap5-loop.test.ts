import fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { AudioSources, LoopRange } from "@gt/contracts";
import { resolveMetronome } from "@gt/generators";
import { fcParams, listFixtures } from "@gt/testkit";
import { ticksToSeconds } from "@gt/timeline";
import { guitarEvents, planWindow } from "../src/index.js";
import { backingPlan, prepare, sampleAutomation } from "./helpers.js";

const pieces = listFixtures().map((name) => prepare(name));
const EPS = 1e-9;

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("expected a value");
  return v;
}

describe("AP-5 loops", () => {
  test("AP-5 looping from B to A produces no event that crosses the loop point (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: pieces.length - 1 }),
        fc.double({ min: 0.25, max: 1, noNaN: true }),
        fc.tuple(fc.nat(30), fc.nat(30)),
        fc.integer({ min: 1, max: 4 }),
        fc.option(fc.tuple(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true })), {
          nil: undefined,
        }),
        (which, speed, [x, y], passes, anyTicks) => {
          const p = must(pieces[which]);
          const bars = p.timeline.bars;
          const i = x % bars.length;
          const j = i + (y % (bars.length - i));
          let loop: LoopRange = { a: must(bars[i]).startTick, b: must(bars[j]).endTick };
          if (anyTicks !== undefined) {
            // Points need not lie on bar boundaries for the plan to hold: cut mid-note too.
            const end = p.timeline.endTick;
            const a = Math.floor(Math.min(...anyTicks) * end);
            loop = { a, b: Math.max(a + 1, Math.ceil(Math.max(...anyTicks) * end)) };
          }
          const sa = ticksToSeconds(p.timeline.tempo, loop.a) / speed;
          const sb = ticksToSeconds(p.timeline.tempo, loop.b) / speed;
          const len = sb - sa;
          const sources: AudioSources = {
            timeline: p.timeline,
            metronome: resolveMetronome({ subdivision: 2, countInBars: 1 }),
            backing: backingPlan(),
            speed,
            loop,
          };
          const end = sb + passes * len;
          const events = planWindow(sources, -3, end);
          for (const e of events) {
            expect(e.time).toBeLessThan(end);
            // The loop point after (or at) the event's start; none lies strictly inside the event.
            const k = Math.max(0, Math.ceil((e.time - sb) / len - 1e-12));
            const point = sb + k * len;
            if (point > e.time + EPS) expect(e.time + e.duration).toBeLessThanOrEqual(point + EPS);
          }
        },
      ),
      fcParams,
    );
  });

  test("AP-5 after B the events of the loop come round again, shifted by one loop length", () => {
    for (const p of pieces) {
      const bars = p.timeline.bars;
      const loop: LoopRange = { a: must(bars[0]).startTick, b: must(bars[Math.min(1, bars.length - 1)]).endTick };
      const sb = ticksToSeconds(p.timeline.tempo, loop.b);
      const len = sb - ticksToSeconds(p.timeline.tempo, loop.a);
      const events = guitarEvents(p.timeline, { t0: 0, t1: sb + 2 * len }, { loop });
      const first = events.filter((e) => e.time < sb);
      const second = events.filter((e) => e.time >= sb && e.time < sb + len);
      const third = events.filter((e) => e.time >= sb + len);
      // Events that start before A (none here: A is tick 0) are not replayed.
      expect(second.map((e) => e.eventId)).toEqual(first.map((e) => e.eventId));
      expect(third.map((e) => e.eventId)).toEqual(first.map((e) => e.eventId));
      first.forEach((e, k) => {
        expect(must(second[k]).time).toBeCloseTo(e.time + len, 9);
        expect(must(third[k]).time).toBeCloseTo(e.time + 2 * len, 9);
        expect(must(second[k]).midi).toBe(e.midi);
      });
    }
  });

  test("AP-5 an event that would cross B is cut at B, its automation with it, and the next pass plays it again", () => {
    const p = prepare("bend-tied");
    const e = must(p.timeline.events.find((x) => x.pitch !== undefined && x.duration >= 960));
    const cut = e.tick + Math.floor(e.duration / 2);
    const loop: LoopRange = { a: 0, b: cut };
    const sb = ticksToSeconds(p.timeline.tempo, cut);
    const whole = must(guitarEvents(p.timeline, { t0: 0, t1: 1000 }).find((x) => x.eventId === e.id));
    const events = guitarEvents(p.timeline, { t0: 0, t1: sb * 3 }, { loop }).filter((x) => x.eventId === e.id);
    expect(events.length).toBeGreaterThanOrEqual(2);
    const firstPass = must(events[0]);
    expect(firstPass.duration).toBeCloseTo(sb - firstPass.time, 9);
    expect(firstPass.duration).toBeLessThan(whole.duration);
    const automation = must(firstPass.pitchAutomation);
    for (const pt of automation.points) expect(pt.time).toBeLessThanOrEqual(firstPass.duration + EPS);
    expect(must(automation.points[automation.points.length - 1]).time).toBeCloseTo(firstPass.duration, 9);
    // The truncated curve still follows the original one.
    const mid = firstPass.duration / 2;
    expect(sampleAutomation(automation, mid)).toBeCloseTo(sampleAutomation(must(whole.pitchAutomation), mid), 9);
    // Pass two starts the same event again from the loop's A.
    const again = events.filter((x) => x.time >= sb - EPS);
    for (const x of again) expect(x.duration).toBeLessThanOrEqual(sb + EPS);
  });

  test("AP-5 a loop that is empty, reversed or negative is ignored", () => {
    const p = must(pieces[0]);
    const plain = planWindow({ timeline: p.timeline, speed: 1 }, 0, 50);
    for (const loop of [
      { a: 100, b: 100 },
      { a: 500, b: 100 },
      { a: -50, b: 100 },
    ]) {
      expect(planWindow({ timeline: p.timeline, speed: 1, loop }, 0, 50)).toEqual(plain);
    }
  });
});
