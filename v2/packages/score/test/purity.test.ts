import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams, rng } from "@gt/testkit";
import type { Score, ScoreEvent } from "@gt/contracts";
import { scoreFromEvents, sliceBars, trackInstrument, transpose, unroll, validate } from "../src/index.js";
import { Q, deepFreeze, firstTrack, instrument, jsonClone, note, randomScore } from "./helpers.js";

/** A random valid score with a repeat around its whole length, so `unroll` has work to do. */
function repeated(seed: number): Score {
  const score = randomScore(seed);
  const last = score.masterBars.length - 1;
  const first = score.masterBars[0];
  const end = score.masterBars[last];
  if (first) first.repeat = { open: true };
  if (end) end.repeat = { ...(end.repeat ?? {}), close: 2 };
  return score;
}

describe("purity", () => {
  test("no function mutates its input score (inputs are deep-frozen and compared afterwards)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), fc.integer({ min: -7, max: 7 }), (seed, n) => {
        const score = repeated(seed);
        const before = jsonClone(score);
        deepFreeze(score);
        validate(score);
        unroll(score);
        transpose(score, n, { refret: "same-shape" });
        transpose(score, n, { refret: "same-position" });
        const bars = firstTrack(score).bars.length;
        sliceBars(score, Math.min(1, bars - 1), bars - 1);
        trackInstrument(firstTrack(score));
        expect(score).toEqual(before);
      }),
      fcParams,
    );
  });

  test("scoreFromEvents does not mutate its events or meta", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
        const r = rng(seed);
        const std = instrument();
        const events: ScoreEvent[] = [];
        let t = 0;
        for (let i = 0; i < 6; i++) {
          const d = r.pick([Q, 2 * Q, 5 * Q]);
          events.push({ tick: t, duration: d, notes: [note(std, r.int(1, 6), r.int(0, 12))] });
          t += d;
        }
        const meta = { title: "x", instrument: std, timeSig: [4, 4] as [number, number], bpm: 100, generator: "events" as const };
        const beforeEvents = jsonClone(events);
        const beforeMeta = jsonClone(meta);
        deepFreeze(events);
        deepFreeze(meta);
        const out = scoreFromEvents(events, meta);
        expect(out.ok).toBe(true);
        expect(events).toEqual(beforeEvents);
        expect(meta).toEqual(beforeMeta);
      }),
      fcParams,
    );
  });

  test("the result of a transform shares no mutable structure with its input", () => {
    const score = randomScore(7);
    const out = transpose(score, 0, { refret: "same-shape" });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value).toEqual(score);
    expect(out.value).not.toBe(score);
    expect(out.value.tracks[0]).not.toBe(score.tracks[0]);
    expect(out.value.masterBars[0]).not.toBe(score.masterBars[0]);
    const beat = firstTrack(out.value).bars[0]?.voices[0]?.[0];
    if (beat) beat.duration = -1;
    expect(firstTrack(score).bars[0]?.voices[0]?.[0]?.duration).not.toBe(-1);
  });
});
