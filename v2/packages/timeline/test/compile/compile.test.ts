import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import type { FretEvent, Score, TempoMap, Timeline } from "@gt/contracts";
import { fcParams, listFixtures } from "@gt/testkit";
import { compile, secondsToTicks, tempoMap, ticksToSeconds } from "../../src/compile/index.js";
import { beat, compileFixture, compileOk, fixtureScore, handScore, randomScore, sortedAndExclusive } from "./helpers.js";

function eventById(tl: Timeline, id: string): FretEvent {
  const e = tl.events.find((x) => x.id === id);
  if (e === undefined) throw new Error(`no event ${id}; have ${tl.events.map((x) => x.id).join(", ")}`);
  return e;
}

function curve(e: FretEvent): [number, number][] {
  return (e.pitch?.points ?? []).map((p) => [p.tick, p.semitones]);
}

function tempoMapOk(score: Score): TempoMap {
  const result = tempoMap(score);
  if (!result.ok) throw new Error(`tempoMap failed: ${result.reason}`);
  return result.value;
}

/** A score whose master bars carry random tempo changes (bar starts and mid-bar). */
function randomTempoScore(seed: number, bpms: number[]): Score {
  const base = randomScore(seed);
  const masterBars = base.masterBars.map((mb, i) => {
    const bpm = bpms[i % bpms.length] as number;
    const tempoChanges = i === 0 ? [{ tick: 0, bpm }] : i % 2 === 0 ? [{ tick: 0, bpm }, { tick: 480, bpm: bpm + 7 }] : [];
    return { ...mb, tempoChanges };
  });
  return { ...base, masterBars };
}

describe("compile: timeline compiler cases", () => {
  test("TL-2 events are sorted by tick and never overlap on one string (all fixtures)", () => {
    for (const name of listFixtures()) {
      expect(sortedAndExclusive(compileFixture(name).events), name).toBeNull();
    }
  });

  test("TL-2 events are sorted by tick and never overlap on one string (generated scores, property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
        const score = randomScore(seed);
        const tl = compileOk(score, score.tracks[0]?.id ?? "");
        expect(sortedAndExclusive(tl.events)).toBeNull();
      }),
      fcParams,
    );
  });

  test("TL-3 bend-full: curve is [(0, 0), (end of rise, 2.0), (duration, 2.0)]", () => {
    const e = eventById(compileFixture("bend-full"), "1920/3");
    expect(e.duration).toBe(1920);
    expect(curve(e)).toEqual([
      [0, 0],
      [960, 2],
      [1920, 2],
    ]);
  });

  test("TL-4 bend tied across two beats: one event, duration is the sum, curve holds 2.0 through the tie", () => {
    const tl = compileFixture("bend-tied");
    expect(tl.events.filter((e) => e.string === 3 && e.fret === 9)).toHaveLength(1);
    expect(tl.events.some((e) => e.id === "1920/3")).toBe(false);
    const e = eventById(tl, "960/3");
    expect(e.duration).toBe(960 + 960);
    expect(curve(e)).toEqual([
      [0, 0],
      [960, 2],
      [1920, 2],
    ]);
  });

  test("TL-5 bend and release: curve returns to 0 by the end", () => {
    const e = eventById(compileFixture("bend-release"), "0/3");
    const points = curve(e);
    expect(points[0]).toEqual([0, 0]);
    expect(Math.max(...points.map((p) => p[1]))).toBe(2);
    expect(points[points.length - 1]).toEqual([e.duration, 0]);
  });

  test("TL-6 pre-bend and release: curve starts at 2.0", () => {
    const e = eventById(compileFixture("prebend-release"), "0/3");
    const points = curve(e);
    expect(points[0]).toEqual([0, 2]);
    expect(points[points.length - 1]).toEqual([e.duration, 0]);
  });

  test("TL-7 repeat with endings: bar spans are in playback order and sourceBar maps back", () => {
    const tl = compileFixture("repeat-endings");
    expect(tl.bars.map((b) => b.sourceBar)).toEqual([0, 1, 2, 3, 0, 1, 4]);
    tl.bars.forEach((b, i) => {
      expect(b.index).toBe(i);
      expect(b.startTick).toBe(i * 3840);
      expect(b.endTick).toBe((i + 1) * 3840);
    });
    expect(tl.endTick).toBe(7 * 3840);
    // Events in a replayed bar come from the same source bar.
    const replay = tl.events.filter((e) => e.src.bar === 4).map((e) => [e.tick - 4 * 3840, e.string, e.fret]);
    const first = tl.events.filter((e) => e.src.bar === 0).map((e) => [e.tick, e.string, e.fret]);
    expect(replay).toEqual(first);
  });

  test("a tempo change at or past its bar's end is neither played nor carried into the next bar", () => {
    const bar = [[beat(0, 3840, [])]];
    const score = handScore([bar, bar, bar], [
      { tempoChanges: [{ tick: 0, bpm: 120 }, { tick: 3840, bpm: 60 }] },
      {},
      { tempoChanges: [{ tick: 0, bpm: 90 }, { tick: 5000, bpm: 30 }] },
    ]);
    const map = tempoMapOk(score);
    expect(map.points.map((p) => [p.tick, p.bpm])).toEqual([
      [0, 120],
      [7680, 90],
    ]);
  });

  test("TL-8 tempo change: ticksToSeconds is continuous and piecewise linear; a 120 bpm bar after a 60 bpm bar is half as long", () => {
    const { score } = fixtureScore("tempo-change");
    const map = tempoMapOk(score);
    expect(compileFixture("tempo-change").tempo).toEqual(map);
    const at = (t: number): number => ticksToSeconds(map, t);
    expect(at(0)).toBe(0);
    expect(at(3840)).toBeCloseTo(4, 12);
    expect(at(7680)).toBeCloseTo(6, 12);
    expect(at(7680) - at(3840)).toBeCloseTo((at(3840) - at(0)) / 2, 12);
    // Continuous at the change, linear inside each segment.
    expect(at(3840 + 1e-9) - at(3840 - 1e-9)).toBeLessThan(1e-9);
    for (const [a, b] of [
      [0, 3840],
      [3840, 7680],
    ] as const) {
      const mid = (a + b) / 2;
      expect(at(mid)).toBeCloseTo((at(a) + at(b)) / 2, 12);
      expect(at(a + 100) - at(a)).toBeCloseTo(at(b) - at(b - 100), 12);
    }
  });

  test("TL-9 hammer chain 5 h 7 h 8: three events, the second and third via hammer, each ending where the next begins", () => {
    const tl = compileFixture("hammer-pull");
    const [a, b, c] = ["0/2", "480/2", "960/2"].map((id) => eventById(tl, id)) as [FretEvent, FretEvent, FretEvent];
    expect([a.fret, b.fret, c.fret]).toEqual([5, 7, 8]);
    expect([a.via, b.via, c.via]).toEqual(["pick", "hammer", "hammer"]);
    expect(a.tick + a.duration).toBe(b.tick);
    expect(b.tick + b.duration).toBe(c.tick);
    expect(c.tick + c.duration).toBe(1440);
  });

  test("TL-10 legato slide 7 to 9: origin has slide.toFret = 9; destination via slide", () => {
    const tl = compileFixture("slide-legato");
    const origin = eventById(tl, "0/3");
    expect(origin.slide).toEqual({ fromFret: 7, toFret: 9, startTick: 360, endTick: 480, kind: "legato" });
    expect(eventById(tl, "480/3").via).toBe("slide");
  });

  test("TL-11 grace before the beat shortens the previous event and does not move the main note", () => {
    const tl = compileFixture("grace-before");
    expect(eventById(tl, "960/3").duration).toBe(930);
    const grace = eventById(tl, "1890/3");
    expect([grace.fret, grace.duration]).toEqual([7, 30]);
    const main = eventById(tl, "1920/3");
    expect([main.fret, main.duration]).toEqual([9, 1920]);
  });

  test("TL-12 a strummed six-note chord is one group with strum indices 0 to 5 in the right direction", () => {
    const tl = compileFixture("strum-chord");
    expect(tl.groups).toHaveLength(2);
    const [down, up] = tl.groups;
    const strums = (indices: number[]): [number, string, number, number][] =>
      indices.map((i) => {
        const e = tl.events[i] as FretEvent;
        return [e.string, e.strum?.dir ?? "", e.strum?.index ?? -1, e.strum?.of ?? -1];
      });
    expect(down?.events).toHaveLength(6);
    expect(strums(down?.events ?? [])).toEqual([1, 2, 3, 4, 5, 6].map((s) => [s, "down", 6 - s, 6]));
    expect(up?.events).toHaveLength(6);
    expect(strums(up?.events ?? [])).toEqual([1, 2, 3, 4, 5, 6].map((s) => [s, "up", s - 1, 6]));
    // Strumming never moves ticks.
    expect(new Set(down?.events.map((i) => tl.events[i]?.tick))).toEqual(new Set([0]));
    expect(new Set(up?.events.map((i) => tl.events[i]?.tick))).toEqual(new Set([1920]));
  });

  test("TL-13 secondsToTicks(ticksToSeconds(t)) = t for every tick (property)", () => {
    const fixtureMap = tempoMapOk(fixtureScore("tempo-change").score);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.array(fc.integer({ min: 20, max: 300 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 0, max: 200_000 }),
        (seed, bpms, tick) => {
          const map = tempoMapOk(randomTempoScore(seed, bpms));
          expect(secondsToTicks(map, ticksToSeconds(map, tick))).toBe(tick);
          expect(secondsToTicks(fixtureMap, ticksToSeconds(fixtureMap, tick))).toBe(tick);
        },
      ),
      fcParams,
    );
  });

  test("compile never mutates its input score and returns a deep-frozen timeline (property)", () => {
    const check = (score: Score, trackId: string): void => {
      const before = structuredClone(score);
      const tl = compileOk(score, trackId);
      expect(score).toStrictEqual(before);
      const stack: unknown[] = [tl];
      while (stack.length > 0) {
        const v = stack.pop();
        if (typeof v === "object" && v !== null) {
          expect(Object.isFrozen(v)).toBe(true);
          stack.push(...Object.values(v));
        }
      }
    };
    for (const name of listFixtures()) {
      const { score, trackId } = fixtureScore(name);
      check(score, trackId);
    }
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
        const score = randomScore(seed);
        check(score, score.tracks[0]?.id ?? "");
      }),
      fcParams,
    );
    expect(compile(randomScore(1), "no-such-track")).toMatchObject({ ok: false, reason: "unknown-track" });
  });
});
