import { describe, expect, test } from "vitest";
import type { MasterBar, Score, TempoMap } from "@gt/contracts";
import { secondsToTicks, tempoMap, ticksToSeconds } from "../../src/compile/index.js";
import { buildTempoMap } from "../../src/compile/tempo.js";
import { beat, handScore } from "./helpers.js";

const BAR = 3840;

/** A score of `n` empty 4/4 bars with the given master-bar overrides. */
function bars(n: number, master: Partial<MasterBar>[] = []): Score {
  return handScore(
    Array.from({ length: n }, () => [[beat(0, BAR, [])]]),
    master,
  );
}

function mapOf(score: Score): TempoMap {
  const result = tempoMap(score);
  if (!result.ok) throw new Error(`tempoMap failed: ${result.reason}`);
  return result.value;
}

describe("compile: tempo map", () => {
  test("ticks before 0 (a count-in) use the first tempo, both ways", () => {
    const map = mapOf(bars(1));
    expect(ticksToSeconds(map, -960)).toBe(-0.5);
    expect(secondsToTicks(map, -0.5)).toBe(-960);
  });

  test("ticks and seconds after the last point keep the last tempo", () => {
    const map = mapOf(bars(3, [{}, { tempoChanges: [{ tick: 0, bpm: 60 }] }]));
    expect(map.points).toEqual([
      { tick: 0, bpm: 120, seconds: 0 },
      { tick: BAR, bpm: 60, seconds: 2 },
    ]);
    expect(ticksToSeconds(map, 3 * BAR)).toBe(10);
    expect(ticksToSeconds(map, 4 * BAR)).toBe(14);
    expect(secondsToTicks(map, 14)).toBe(4 * BAR);
  });

  test("an empty map falls back to 120 bpm", () => {
    const empty: TempoMap = { points: [] };
    expect(ticksToSeconds(empty, 960)).toBe(0.5);
    expect(secondsToTicks(empty, 0.5)).toBe(960);
  });

  test("non-finite input never gives NaN: NaN gives 0, infinities pass through", () => {
    const map = mapOf(bars(2, [{}, { tempoChanges: [{ tick: 0, bpm: 60 }] }]));
    expect(ticksToSeconds(map, Number.NaN)).toBe(0);
    expect(secondsToTicks(map, Number.NaN)).toBe(0);
    expect(ticksToSeconds(map, Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(ticksToSeconds(map, Number.NEGATIVE_INFINITY)).toBe(Number.NEGATIVE_INFINITY);
    expect(secondsToTicks(map, Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(secondsToTicks(map, Number.NEGATIVE_INFINITY)).toBe(Number.NEGATIVE_INFINITY);
  });

  test("bar 0 with only a mid-bar change starts at that tempo; no tempo at all means 120", () => {
    expect(mapOf(bars(1, [{ tempoChanges: [{ tick: 1920, bpm: 90 }] }])).points).toEqual([{ tick: 0, bpm: 90, seconds: 0 }]);
    expect(mapOf(bars(1, [{ tempoChanges: [] }])).points).toEqual([{ tick: 0, bpm: 120, seconds: 0 }]);
  });

  test("bpm is clamped to 1..1000; non-positive or non-finite changes are ignored", () => {
    const map = mapOf(
      bars(3, [
        { tempoChanges: [{ tick: 0, bpm: 0.001 }] },
        { tempoChanges: [{ tick: 0, bpm: 1e9 }] },
        {
          tempoChanges: [
            { tick: 0, bpm: 0 },
            { tick: 0, bpm: -5 },
            { tick: 0, bpm: Number.NaN },
            { tick: Number.NaN, bpm: 200 },
            { tick: 0, bpm: Number.POSITIVE_INFINITY },
          ],
        },
      ]),
    );
    expect(map.points).toEqual([
      { tick: 0, bpm: 1, seconds: 0 },
      { tick: BAR, bpm: 1000, seconds: 240 },
    ]);
    for (const t of [0, 1, BAR, 2 * BAR + 17]) expect(secondsToTicks(map, ticksToSeconds(map, t))).toBe(t);
  });

  test("changes are sorted, negative ticks start the bar, the later of two at one tick wins, changes past the bar are ignored", () => {
    const map = mapOf(
      bars(1, [
        {
          tempoChanges: [
            { tick: 1920, bpm: 100 },
            { tick: -5, bpm: 80 },
            { tick: 1920, bpm: 150 },
            { tick: 5000, bpm: 200 },
          ],
        },
      ]),
    );
    expect(map.points).toEqual([
      { tick: 0, bpm: 80, seconds: 0 },
      { tick: 1920, bpm: 150, seconds: 1.5 },
    ]);
  });

  test("buildTempoMap with no bars, or a bar whose master bar is missing, still starts at tick 0", () => {
    const score = bars(1, [{ tempoChanges: [{ tick: 0, bpm: 90 }] }]);
    expect(buildTempoMap(score, []).points).toEqual([{ tick: 0, bpm: 90, seconds: 0 }]);
    expect(buildTempoMap(score, [{ index: 0, sourceBar: 5, pass: 1, startTick: 0, endTick: BAR }]).points).toEqual([
      { tick: 0, bpm: 120, seconds: 0 },
    ]);
  });

  test("tempoMap passes an unroll failure through", () => {
    expect(tempoMap(bars(1, [{ timeSig: [0, 4] }]))).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
  });
});
