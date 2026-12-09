import { fcParams } from "@gt/testkit";
import type { MetronomeConfig, MetronomeInput, Subdivision } from "@gt/contracts";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { clicks, resolveMetronome, tempoFromTaps, trainerTempo } from "../../src/metronome/index.js";

function cfg(input: MetronomeInput): MetronomeConfig {
  return resolveMetronome(input);
}

function collect(c: MetronomeConfig, from: number, to: number) {
  return [...clicks(c, from, to)];
}

describe("metronome", () => {
  it("ME-1 4/4 at 120 clicks at 0, 0.5, 1.0, 1.5 s in bar 1", () => {
    const out = collect(cfg({ bpm: 120, beatsPerBar: 4 }), 1, 1);
    expect(out.map((c) => c.time)).toEqual([0, 0.5, 1.0, 1.5]);
    expect(out.map((c) => c.beat)).toEqual([1, 2, 3, 4]);
    expect(out.every((c) => c.bar === 1 && c.sub === 0)).toBe(true);
    expect(out[0]?.level).toBe("accent");
  });

  it("ME-2 swing 66% puts the off-beat eighth at 0.66 of the beat", () => {
    const out = collect(cfg({ bpm: 60, beatsPerBar: 4, subdivision: 2, swing: 66 }), 1, 1);
    expect(out[0]?.time).toBeCloseTo(0, 9);
    expect(out[1]?.sub).toBe(1);
    expect(out[1]?.time).toBeCloseTo(0.66, 9);
    expect(out[2]?.time).toBeCloseTo(1, 9);
  });

  it("ME-3 trainer +5 every 2 bars from 100 to 120 reaches 120 at bar 9 and holds", () => {
    const c = cfg({ bpm: 100, trainer: { step: 5, everyBars: 2, target: 120 } });
    const tempos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20].map((b) => trainerTempo(c, b));
    expect(tempos).toEqual([100, 100, 105, 105, 110, 110, 115, 115, 120, 120, 120]);
  });

  it("ME-3 trainer keeps click times continuous across tempo changes", () => {
    const c = cfg({
      bpm: 120,
      beatsPerBar: 2,
      trainer: { step: 60, everyBars: 1, target: 240 },
    });
    // bar 1 at 120 bpm (0.5 s beats), bar 2 at 180 bpm (1/3 s beats)
    const out = collect(c, 1, 2);
    const times = out.map((x) => x.time);
    expect(times.length).toBe(4);
    expect(times[0]).toBeCloseTo(0, 9);
    expect(times[1]).toBeCloseTo(0.5, 9);
    expect(times[2]).toBeCloseTo(1, 9);
    expect(times[3]).toBeCloseTo(1 + 1 / 3, 9);
  });

  it("ME-4 silent bars 2 on, 2 off: bars 3 and 4 are inaudible, bar 5 audible", () => {
    const c = cfg({ silentBars: { play: 2, mute: 2 } });
    const out = collect(c, 1, 5);
    const audible = (bar: number) => out.filter((x) => x.bar === bar).map((x) => x.audible);
    expect(audible(1).every(Boolean)).toBe(true);
    expect(audible(2).every(Boolean)).toBe(true);
    expect(audible(3).length).toBe(4);
    expect(audible(3).some(Boolean)).toBe(false);
    expect(audible(4).some(Boolean)).toBe(false);
    expect(audible(5).every(Boolean)).toBe(true);
  });

  it("ME-5 tempoFromTaps with taps 500 ms apart returns 120", () => {
    const r = tempoFromTaps([0, 500, 1000, 1500], 1600);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(120, 6);
  });

  it("ME-5 tempoFromTaps ignores a tap under 120 ms after the last", () => {
    const r = tempoFromTaps([0, 500, 550, 1000], 1100);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(120, 6);
  });

  it("ME-5 tempoFromTaps resets after 3 s", () => {
    const stale = tempoFromTaps([0, 500, 1000], 5000);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.reason).toBe("not-enough-taps");
    // a gap of more than 3 s between taps starts a new run
    const r = tempoFromTaps([0, 500, 5000, 5400], 5500);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(150, 6);
    expect(tempoFromTaps([], 0).ok).toBe(false);
    expect(tempoFromTaps([100], 200).ok).toBe(false);
  });

  it("ME-6 resolveMetronome clamps every field and drops swing when subdivision is not 2", () => {
    const hi = cfg({ bpm: 9999, beatsPerBar: 99, subdivision: 3, swing: 99, countInBars: 99 });
    expect(hi.bpm).toBe(400);
    expect(hi.beatsPerBar).toBe(16);
    expect(hi.swing).toBe(50);
    expect(hi.levels.length).toBe(16 * 3);
    const lo = cfg({ bpm: -5, beatsPerBar: 0, subdivision: 2, swing: 10 });
    expect(lo.bpm).toBe(20);
    expect(lo.beatsPerBar).toBe(1);
    expect(lo.swing).toBe(50);
    expect(cfg({ subdivision: 2, swing: 99 }).swing).toBe(75);
    expect(cfg({ subdivision: 2, swing: 66 }).swing).toBe(66);
    expect(cfg({ subdivision: 4, swing: 66 }).swing).toBe(50);
    expect(cfg({}).levels.length).toBe(4);
  });

  it("ME-7 6/8 with a dotted-quarter pulse at 60 puts eighths 1/3 s apart", () => {
    const c = cfg({ bpm: 60, beatsPerBar: 2, beatUnit: "dotted-quarter", subdivision: 3 });
    const out = collect(c, 1, 1);
    expect(out.length).toBe(6);
    const times = out.map((x) => x.time);
    for (let i = 1; i < times.length; i++) {
      expect((times[i] ?? 0) - (times[i - 1] ?? 0)).toBeCloseTo(1 / 3, 9);
    }
  });

  it("clicks yields nothing for non-finite bars unless a timer bounds the run", () => {
    const c = cfg({ bpm: 120 });
    expect(collect(c, Number.NaN, 3)).toEqual([]);
    expect(collect(c, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toEqual([]);
    expect(collect(c, 1, Number.NaN)).toEqual([]);
    expect(collect(c, 1, Number.POSITIVE_INFINITY)).toEqual([]);
    const timed = cfg({ bpm: 120, timerSeconds: 1 });
    expect(collect(timed, 1, Number.POSITIVE_INFINITY).map((x) => x.time)).toEqual([0, 0.5]);
  });

  it("clicks starts a large fromBar from the closed-form start time", () => {
    const c = cfg({ bpm: 100, beatsPerBar: 3, trainer: { step: 7, everyBars: 3, target: 160 } });
    let start = 0;
    for (let b = 1; b < 40; b++) start += (3 * 60) / trainerTempo(c, b);
    expect(collect(c, 40, 40)[0]?.time).toBeCloseTo(start, 9);
    const far = collect(c, 1e12, 1e12);
    expect(far.length).toBe(3);
    expect(Number.isFinite(far[0]?.time)).toBe(true);
  });

  it("tempoFromTaps fails on non-finite taps or now", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(tempoFromTaps([0, bad, 1000], 1100)).toEqual({ ok: false, reason: "not-enough-taps" });
      expect(tempoFromTaps([0, 500, 1000], bad)).toEqual({ ok: false, reason: "not-enough-taps" });
    }
  });

  it("tempoFromTaps sorts unsorted taps without mutating the input", () => {
    const taps = [1500, 0, 1000, 500];
    const r = tempoFromTaps(taps, 1600);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(120, 6);
    expect(taps).toEqual([1500, 0, 1000, 500]);
  });

  it("count-in bars are numbered 0 and below with negative times", () => {
    const c = cfg({ bpm: 120, beatsPerBar: 4, countInBars: 1 });
    const out = collect(c, 0, 1);
    expect(out.slice(0, 4).map((x) => x.bar)).toEqual([0, 0, 0, 0]);
    expect(out.slice(0, 4).map((x) => x.time)).toEqual([-2, -1.5, -1, -0.5]);
    expect(out[4]?.time).toBe(0);
  });

  it("silent level clicks are emitted but inaudible", () => {
    const c = cfg({ beatsPerBar: 2, levels: ["accent", "silent"] });
    const out = collect(c, 1, 1);
    expect(out.map((x) => x.audible)).toEqual([true, false]);
  });

  it("timer stops the click stream", () => {
    const c = cfg({ bpm: 120, timerSeconds: 1 });
    expect(collect(c, 1, 10).map((x) => x.time)).toEqual([0, 0.5]);
  });

  it("property: click times are strictly increasing", () => {
    fc.assert(
      fc.property(
        fc.record({
          bpm: fc.double({ min: 20, max: 400, noNaN: true }),
          beatsPerBar: fc.integer({ min: 1, max: 16 }),
          subdivision: fc.constantFrom<Subdivision>(1, 2, 3, 4, 5, 6, 8),
          swing: fc.double({ min: 50, max: 75, noNaN: true }),
          countInBars: fc.integer({ min: 0, max: 4 }),
          trainer: fc.option(
            fc.record({
              step: fc.integer({ min: 1, max: 50 }),
              everyBars: fc.integer({ min: 1, max: 8 }),
              target: fc.integer({ min: 20, max: 400 }),
            }),
            { nil: undefined },
          ),
        }),
        (raw) => {
          const input: MetronomeInput = { ...raw };
          if (raw.trainer === undefined) delete input.trainer;
          const c = resolveMetronome(input);
          const out = [...clicks(c, 1 - c.countInBars, 6)];
          for (let i = 1; i < out.length; i++) {
            expect((out[i]?.time ?? 0) > (out[i - 1]?.time ?? 0)).toBe(true);
          }
        },
      ),
      fcParams,
    );
  });

  it("property: every resolved config field is inside its documented range", () => {
    const wild = fc.oneof(
      fc.double(),
      fc.integer({ min: -100, max: 1000 }),
      fc.constantFrom(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN),
    );
    fc.assert(
      fc.property(
        fc.record(
          {
            bpm: wild,
            beatsPerBar: wild,
            subdivision: wild as fc.Arbitrary<Subdivision>,
            swing: wild,
            countInBars: wild,
            timerSeconds: wild,
            trainer: fc.record({ step: wild, everyBars: wild, target: wild }),
            silentBars: fc.record({ play: wild, mute: wild }),
          },
          { requiredKeys: [] },
        ),
        (input) => {
          const c = resolveMetronome(input);
          expect(c.bpm).toBeGreaterThanOrEqual(20);
          expect(c.bpm).toBeLessThanOrEqual(400);
          expect(Number.isInteger(c.beatsPerBar)).toBe(true);
          expect(c.beatsPerBar).toBeGreaterThanOrEqual(1);
          expect(c.beatsPerBar).toBeLessThanOrEqual(16);
          expect([1, 2, 3, 4, 5, 6, 8]).toContain(c.subdivision);
          expect(c.swing).toBeGreaterThanOrEqual(50);
          expect(c.swing).toBeLessThanOrEqual(75);
          if (c.subdivision !== 2) expect(c.swing).toBe(50);
          expect(c.levels.length).toBe(c.beatsPerBar * c.subdivision);
          expect(Number.isInteger(c.countInBars)).toBe(true);
          expect(c.countInBars).toBeGreaterThanOrEqual(0);
          expect(c.countInBars).toBeLessThanOrEqual(8);
          if (c.trainer) {
            expect(c.trainer.target).toBeGreaterThanOrEqual(20);
            expect(c.trainer.target).toBeLessThanOrEqual(400);
            expect(c.trainer.everyBars).toBeGreaterThanOrEqual(1);
            expect(c.trainer.step).not.toBe(0);
          }
          if (c.silentBars) {
            expect(c.silentBars.play).toBeGreaterThanOrEqual(1);
            expect(c.silentBars.mute).toBeGreaterThanOrEqual(1);
          }
          if (c.timerSeconds !== undefined) expect(c.timerSeconds).toBeGreaterThan(0);
        },
      ),
      fcParams,
    );
  });
});
