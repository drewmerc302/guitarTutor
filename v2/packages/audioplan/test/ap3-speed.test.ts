import { describe, expect, test } from "vitest";
import type { AudioEvent, AudioSources } from "@gt/contracts";
import { resolveMetronome } from "@gt/generators";
import { listFixtures } from "@gt/testkit";
import { planWindow } from "../src/index.js";
import { backingPlan, horizon, prepare } from "./helpers.js";

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("expected a value");
  return v;
}

function shape(e: AudioEvent): string {
  switch (e.voice) {
    case "guitar":
      return `guitar ${e.eventId} ${e.midi}`;
    case "bass":
      return `bass ${e.midi}`;
    case "click":
      return `click ${e.level}`;
    case "drum":
      return `drum ${e.piece}`;
    case "comping":
      return `comping ${e.strumIndex} ${e.midi}`;
  }
}

describe("AP-3 speed", () => {
  for (const name of listFixtures()) {
    test(`AP-3 ${name}: speed 0.5 doubles every time and duration and leaves MIDI notes unchanged`, () => {
      const p = prepare(name);
      const make = (speed: number): AudioSources => ({
        timeline: p.timeline,
        metronome: resolveMetronome({ subdivision: 2, swing: 60, countInBars: 1 }),
        backing: backingPlan(),
        speed,
      });
      const fast = planWindow(make(1), -100, horizon(p.timeline, 0.5));
      const slow = planWindow(make(0.5), -100, horizon(p.timeline, 0.5));
      expect(slow.length).toBe(fast.length);
      expect(fast.length).toBeGreaterThan(0);
      fast.forEach((a, i) => {
        const b = must(slow[i]);
        expect(shape(b)).toBe(shape(a));
        expect(b.time).toBeCloseTo(a.time * 2, 9);
        const dead = a.voice === "guitar" && a.mute === "dead";
        const clickOrDrum = a.voice === "click" || a.voice === "drum";
        if (dead || clickOrDrum) {
          // A noise burst, a click or a hit is a sound, not a musical length: speed never stretches it
          // past its absolute length (see DEAD_MAX_SECONDS, CLICK_SECONDS, DRUM_SECONDS).
          expect(b.duration).toBeGreaterThanOrEqual(a.duration);
        } else {
          expect(b.duration).toBeCloseTo(a.duration * 2, 9);
        }
        expect(b.velocity).toBe(a.velocity);
        if (a.voice === "guitar" && b.voice === "guitar") {
          expect(b.pitchAutomation === undefined).toBe(a.pitchAutomation === undefined);
          if (a.pitchAutomation !== undefined && b.pitchAutomation !== undefined && !dead) {
            a.pitchAutomation.points.forEach((pt, k) => {
              const q = must(b.pitchAutomation?.points[k]);
              expect(q.time).toBeCloseTo(pt.time * 2, 9);
              expect(q.semitones).toBe(pt.semitones);
            });
          }
        }
      });
    });
  }

  test("AP-3 vibrato starts twice as late and cycles at half the rate", () => {
    const p = prepare("vibrato");
    const at = (speed: number) =>
      planWindow({ timeline: p.timeline, speed }, 0, horizon(p.timeline, 0.5)).flatMap((e) =>
        e.voice === "guitar" && e.pitchAutomation?.vibrato !== undefined ? [e.pitchAutomation.vibrato] : [],
      );
    const one = at(1);
    const half = at(0.5);
    expect(one.length).toBeGreaterThan(0);
    one.forEach((v, i) => {
      const h = must(half[i]);
      expect(h.startTime).toBeCloseTo(v.startTime * 2, 9);
      expect(h.rate).toBeCloseTo(v.rate / 2, 9);
      expect(h.depth).toBe(v.depth);
    });
  });

  test("AP-3 speed outside 0.25 to 1 is clamped, and a non-finite speed plays at 1", () => {
    const p = prepare("bend-full");
    const run = (speed: number) => planWindow({ timeline: p.timeline, speed }, 0, 100).map((e) => e.time);
    expect(run(0.01)).toEqual(run(0.25));
    expect(run(7)).toEqual(run(1));
    expect(run(Number.NaN)).toEqual(run(1));
  });
});
