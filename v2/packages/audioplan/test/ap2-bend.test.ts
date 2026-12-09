import { describe, expect, test } from "vitest";
import type { GuitarAudioEvent } from "@gt/contracts";
import { guitarEvents } from "../src/index.js";
import { frameOf, horizon, prepare, sampleAutomation, secondsBetween } from "./helpers.js";

const BEND_FIXTURES = [
  "bend-full",
  "bend-half",
  "bend-release",
  "bend-release-pull",
  "bend-tied",
  "prebend-release",
  "double-stop-bend",
  "unison-bend",
  "blues-12bar-bm",
];

describe("AP-2 bend automation is the curve the neck shows", () => {
  for (const name of BEND_FIXTURES) {
    test(`AP-2 ${name}: automation sampled at the midpoint equals frameAt pitchOffset`, () => {
      const p = prepare(name);
      const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
      const byId = new Map<string, GuitarAudioEvent>(planned.map((e) => [e.eventId, e]));
      let checked = 0;
      for (const e of p.timeline.events) {
        if (e.pitch === undefined || e.slide !== undefined || e.flags.dead) continue;
        if (!e.pitch.points.some((pt) => pt.semitones !== 0)) continue;
        const audio = byId.get(e.id);
        expect(audio, `${name} ${e.id}`).toBeDefined();
        const automation = audio?.pitchAutomation;
        expect(automation, `${name} ${e.id} has automation`).toBeDefined();
        if (automation === undefined) continue;
        for (const fraction of [0.5, 0.25, 0.75]) {
          const tick = e.tick + e.duration * fraction;
          const active = frameOf(p, tick).active.find((m) => m.eventId === e.id);
          if (active === undefined) {
            expect(fraction, `${name} ${e.id} must be active at its midpoint`).not.toBe(0.5);
            continue;
          }
          const seconds = secondsBetween(p.timeline, e.tick, tick);
          expect(sampleAutomation(automation, seconds), `${name} ${e.id} at ${fraction}`).toBeCloseTo(
            active.pitchOffset,
            9,
          );
          if (fraction === 0.5) checked++;
        }
      }
      expect(checked, `${name} has bend events to check`).toBeGreaterThan(0);
    });
  }

  test("AP-2 a bend's points are the curve in seconds, with a point at 0 and at the duration", () => {
    const p = prepare("bend-full");
    const e = p.timeline.events.find((x) => x.pitch !== undefined);
    if (e?.pitch === undefined) throw new Error("no bend event");
    const audio = guitarEvents(p.timeline, { t0: -1, t1: 100 }).find((x) => x.eventId === e.id);
    const points = audio?.pitchAutomation?.points ?? [];
    expect(points.map((pt) => pt.semitones)).toEqual(e.pitch.points.map((pt) => pt.semitones));
    expect(points[0]?.time).toBe(0);
    expect(points[points.length - 1]?.time).toBeCloseTo(audio?.duration ?? -1, 9);
    for (let i = 1; i < points.length; i++) {
      expect((points[i]?.time ?? 0) >= (points[i - 1]?.time ?? 0)).toBe(true);
    }
  });
});
