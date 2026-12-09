import { describe, expect, test } from "vitest";
import type { AudioSources, BackingPlan, CompingStrum, TempoMap } from "@gt/contracts";
import { loadFixture } from "@gt/testkit";
import { CHUCK_MAX_SECONDS, compingEvents, guitarEvents, planWindow } from "../src/index.js";
import { backingPlan, horizon, prepare } from "./helpers.js";

const tempo120: TempoMap = { points: [{ tick: 0, bpm: 120, seconds: 0 }] };

/** A one-strum plan: a half-note (1 s at 120 bpm) strum of the six pitches, struck as `strike`. */
function strumPlan(strike: CompingStrum["strike"]): BackingPlan {
  return {
    ...backingPlan(),
    comping: [{ tick: 0, duration: 1920, dir: "down", strike, midi: [52, 40, 59, 47, 64, 56], velocity: 0.8 }],
  };
}

function comp(strike: CompingStrum["strike"], speed = 1) {
  return compingEvents({ backing: strumPlan(strike), tempo: tempo120, speed }, { t0: 0, t1: 100 });
}

describe("comping articulation by strike (WP-30 finding 1)", () => {
  test("full and light keep every note to the strum's end", () => {
    for (const strike of ["full", "light"] as const) {
      const events = comp(strike);
      expect(events.map((e) => e.midi)).toEqual([52, 40, 59, 47, 64, 56]);
      for (const e of events) expect(e.time + e.duration).toBeCloseTo(1, 9);
    }
  });

  test("chuck: every note at most 60 ms of playback time, at any speed", () => {
    for (const speed of [1, 0.5, 0.25]) {
      const events = comp("chuck", speed);
      expect(events).toHaveLength(6);
      for (const e of events) {
        expect(e.duration).toBeLessThanOrEqual(CHUCK_MAX_SECONDS + 1e-12);
        expect(e.duration).toBeGreaterThan(0);
      }
    }
  });

  test("palm: at most a quarter of the strum, staccato: half of it", () => {
    for (const speed of [1, 0.5]) {
      const strum = 1 / speed;
      const palm = comp("palm", speed);
      expect(palm).toHaveLength(6);
      for (const e of palm) expect(e.duration).toBeLessThanOrEqual(strum / 4 + 1e-12);
      expect(palm[0]?.duration).toBeCloseTo(strum / 4, 9);
      const stac = comp("staccato", speed);
      expect(stac).toHaveLength(6);
      for (const e of stac) expect(e.duration).toBeLessThanOrEqual(strum / 2 + 1e-12);
      expect(stac[0]?.duration).toBeCloseTo(strum / 2, 9);
    }
  });

  test("bass: only the lowest-pitched note, at the strum's start", () => {
    const events = comp("bass");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ midi: 40, strumIndex: 0, time: 0 });
    expect(events[0]?.duration).toBeCloseTo(1, 9);
  });

  test("none emits nothing", () => {
    expect(comp("none")).toEqual([]);
  });
});

describe("looped planning work is bounded by the output (WP-30 finding 2)", () => {
  test("a window near t = 1e7 s with a 1 s loop is fast and equals the same pass of a nearby window", () => {
    const p = prepare("blues-12bar-bm");
    const sources: AudioSources = {
      timeline: p.timeline,
      backing: backingPlan(),
      tempo: tempo120,
      speed: 1,
      loop: { a: 0, b: 1920 },
    };
    const far = 1e7;
    const near = 5;
    const started = performance.now();
    const farEvents = planWindow(sources, far + 0.1, far + 0.9);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(50);
    const nearEvents = planWindow(sources, near + 0.1, near + 0.9);
    expect(farEvents.length).toBeGreaterThan(0);
    expect(farEvents.map((e) => [e.voice, "midi" in e ? e.midi : null])).toEqual(nearEvents.map((e) => [e.voice, "midi" in e ? e.midi : null]));
    farEvents.forEach((e, i) => {
      const r = nearEvents[i];
      expect(e.time - far).toBeCloseTo((r?.time ?? NaN) - near, 6);
      expect(e.duration).toBeCloseTo(r?.duration ?? NaN, 6);
    });
  });
});

describe("fixture pitches (WP-30 finding 4)", () => {
  test("guitarEvents midi equals expected.events.json for drop-d-capo2 and seven-string", () => {
    for (const name of ["drop-d-capo2", "seven-string"]) {
      const expected = loadFixture(name).expected.events;
      const planned = guitarEvents(prepare(name).timeline, { t0: -1, t1: horizon(prepare(name).timeline, 1) });
      expect(planned.length).toBe(expected.length);
      for (const e of expected) {
        const audio = planned.find((x) => x.eventId === e.id);
        expect(audio?.midi).toBe(e.midi);
      }
    }
  });
});
