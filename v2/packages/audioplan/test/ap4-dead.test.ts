import { describe, expect, test } from "vitest";
import type { GuitarAudioEvent } from "@gt/contracts";
import { listFixtures } from "@gt/testkit";
import { guitarEvents } from "../src/index.js";
import { horizon, prepare, withEvents } from "./helpers.js";

describe("AP-4 dead notes", () => {
  test("AP-4 a dead note has no pitch automation and a duration of at most 60 ms (dead-note fixture)", () => {
    const p = prepare("dead-note");
    for (const speed of [1, 0.5, 0.25]) {
      const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, speed) }, { speed });
      const dead = events.filter((e) => e.mute === "dead");
      expect(dead.length).toBeGreaterThan(0);
      for (const e of dead) {
        expect(e.pitchAutomation).toBeUndefined();
        expect(e.duration).toBeLessThanOrEqual(0.06);
        expect(e.duration).toBeGreaterThan(0);
      }
    }
  });

  test("AP-4 holds for every dead note in every fixture", () => {
    for (const name of listFixtures()) {
      const p = prepare(name);
      const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
      const deadIds = new Set(p.timeline.events.filter((e) => e.flags.dead).map((e) => e.id));
      for (const e of events) {
        if (deadIds.has(e.eventId)) {
          expect(e.mute, `${name} ${e.eventId}`).toBe("dead");
          expect(e.pitchAutomation).toBeUndefined();
          expect(e.duration).toBeLessThanOrEqual(0.06);
        }
      }
    }
  });

  test("AP-4 a dead note drops the bend, slide and vibrato it carries", () => {
    const p = prepare("bend-full");
    const dead = withEvents(p.timeline, (e) => ({
      ...e,
      flags: { ...e.flags, dead: true },
      vibrato: { depth: "wide", startTick: 100 },
    }));
    const events = guitarEvents(dead, { t0: -1, t1: 100 });
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(e.mute).toBe("dead");
      expect(e.pitchAutomation).toBeUndefined();
      expect(e.duration).toBeLessThanOrEqual(0.06);
    }
  });

  test("AP-4 a dead note that is also palm muted is dead", () => {
    const p = prepare("palm-mute");
    const both = withEvents(p.timeline, (e) => ({ ...e, flags: { ...e.flags, palmMute: true, dead: true } }));
    const events: GuitarAudioEvent[] = guitarEvents(both, { t0: -1, t1: 100 });
    expect(events.every((e) => e.mute === "dead")).toBe(true);
  });
});
