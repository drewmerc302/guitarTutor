import { describe, expect, test } from "vitest";
import type { AudioSources, TempoMap } from "@gt/contracts";
import { VIBRATO_RATE_HZ as LENS_VIBRATO_RATE_HZ } from "@gt/lens";
import { resolveMetronome } from "@gt/generators";
import {
  DEAD_MAX_SECONDS,
  VIBRATO_DEPTH_SEMITONES,
  VIBRATO_RATE_HZ,
  bassEvents,
  clickEvents,
  compingEvents,
  drumEvents,
  guitarEvents,
  planWindow,
  velocityOf,
} from "../src/index.js";
import { backingPlan, frameOf, horizon, prepare, secondsBetween } from "./helpers.js";

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error("expected a value");
  return v;
}

const fraction = (x: number): number => x - Math.floor(x);

describe("vibrato matches the neck", () => {
  test("the rate table equals the one frameAt uses", () => {
    expect(VIBRATO_RATE_HZ).toEqual(LENS_VIBRATO_RATE_HZ);
  });

  test("depth, rate and onset equal what frameAt shows for slight and wide vibrato", () => {
    const p = prepare("vibrato");
    const events = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
    const seen = new Set<string>();
    for (const e of p.timeline.events) {
      if (e.vibrato === undefined) continue;
      seen.add(e.vibrato.depth);
      const audio = must(events.find((x) => x.eventId === e.id));
      const v = must(audio.pitchAutomation?.vibrato);
      expect(v.rate).toBe(LENS_VIBRATO_RATE_HZ[e.vibrato.depth]);
      expect(v.depth).toBe(VIBRATO_DEPTH_SEMITONES[e.vibrato.depth]);
      expect(v.startTime).toBeCloseTo(secondsBetween(p.timeline, e.tick, e.tick + e.vibrato.startTick), 9);
      // Frame: depth in string spacings at 0.5 spacing per semitone; phase from the same onset and rate.
      const tick = e.tick + e.vibrato.startTick + 200;
      const active = must(frameOf(p, tick).active.find((m) => m.eventId === e.id));
      expect(v.depth * 0.5).toBeCloseTo(must(active.vibrato).depth, 9);
      const seconds = secondsBetween(p.timeline, e.tick, tick);
      // The frame rounds the phase to 6 decimals.
      expect(fraction((seconds - v.startTime) * v.rate)).toBeCloseTo(must(active.vibrato).phase, 5);
    }
    expect([...seen].sort()).toEqual(["slight", "wide"]);
  });

  test("a note with vibrato and no bend gets a flat curve plus the vibrato", () => {
    const p = prepare("vibrato");
    const e = must(p.timeline.events.find((x) => x.vibrato !== undefined && x.pitch === undefined));
    const audio = must(guitarEvents(p.timeline, { t0: -1, t1: 100 }).find((x) => x.eventId === e.id));
    const a = must(audio.pitchAutomation);
    expect(a.points.every((pt) => pt.semitones === 0)).toBe(true);
    expect(must(a.points[a.points.length - 1]).time).toBeCloseTo(audio.duration, 9);
  });
});

describe("slides move the pitch", () => {
  test("a legato slide travels to the destination fret over its span, then holds", () => {
    const p = prepare("slide-legato");
    const e = must(p.timeline.events.find((x) => x.slide?.kind === "legato"));
    const slide = must(e.slide);
    const audio = must(guitarEvents(p.timeline, { t0: -1, t1: 100 }).find((x) => x.eventId === e.id));
    const a = must(audio.pitchAutomation);
    expect(must(a.points[0]).semitones).toBe(0);
    expect(must(a.points[a.points.length - 1]).semitones).toBe(slide.toFret - e.fret);
  });

  test("a slide in starts below or above the fret and arrives at 0", () => {
    const p = prepare("slide-in-below");
    const e = must(p.timeline.events.find((x) => x.slide?.kind === "in"));
    const slide = must(e.slide);
    const a = must(
      guitarEvents(p.timeline, { t0: -1, t1: 100 }).find((x) => x.eventId === e.id)?.pitchAutomation,
    );
    expect(must(a.points[0]).semitones).toBe(slide.fromFret - e.fret);
    expect(must(a.points[a.points.length - 1]).semitones).toBe(0);
  });
});

describe("guitar flags and velocity", () => {
  test("palm mute, dead and harmonic reach the event; plain notes carry no mute", () => {
    const palm = prepare("palm-mute");
    const planned = guitarEvents(palm.timeline, { t0: -1, t1: 100 });
    expect(planned.some((e) => e.mute === "palm")).toBe(true);
    for (const e of palm.timeline.events) {
      const audio = must(planned.find((x) => x.eventId === e.id));
      expect(audio.mute).toBe(e.flags.dead ? "dead" : e.flags.palmMute ? "palm" : undefined);
      expect("mute" in audio).toBe(audio.mute !== undefined);
    }
    const harmonic = prepare("natural-harmonic");
    const hs = guitarEvents(harmonic.timeline, { t0: -1, t1: 100 });
    expect(hs.some((e) => e.harmonic)).toBe(true);
    for (const e of harmonic.timeline.events) {
      expect(must(hs.find((x) => x.eventId === e.id)).harmonic).toBe(e.flags.harmonic !== undefined);
    }
  });

  test("midi is the event's pitch, with capo and tuning already applied by compile", () => {
    for (const name of ["drop-d-capo2", "seven-string"]) {
      const p = prepare(name);
      const planned = guitarEvents(p.timeline, { t0: -1, t1: horizon(p.timeline, 1) });
      expect(planned.length).toBe(p.timeline.events.length);
      for (const e of p.timeline.events) {
        const audio = must(planned.find((x) => x.eventId === e.id));
        expect(audio.midi).toBe(e.midi);
        expect(audio.string).toBe(e.string);
      }
    }
  });

  test("velocity: accent up, ghost down, palm mute down, always within 0 to 1", () => {
    const flags = { palmMute: false, letRing: false, dead: false, ghost: false, staccato: false } as const;
    const plain = velocityOf({ ...flags, accent: 0 });
    expect(velocityOf({ ...flags, accent: 1 })).toBeGreaterThan(plain);
    expect(velocityOf({ ...flags, accent: 2 })).toBeGreaterThan(velocityOf({ ...flags, accent: 1 }));
    expect(velocityOf({ ...flags, accent: 0, ghost: true })).toBeLessThan(plain);
    expect(velocityOf({ ...flags, accent: 0, palmMute: true })).toBeLessThan(plain);
    for (const accent of [0, 1, 2] as const) {
      for (const ghost of [false, true]) {
        for (const palmMute of [false, true]) {
          for (const dead of [false, true]) {
            const v = velocityOf({ ...flags, accent, ghost, palmMute, dead });
            expect(v).toBeGreaterThan(0);
            expect(v).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  test("a ghost note in the ghost-note fixture is quieter than the plain notes", () => {
    const p = prepare("ghost-note");
    const planned = guitarEvents(p.timeline, { t0: -1, t1: 100 });
    const ghost = planned.filter((e) => p.timeline.events.find((x) => x.id === e.eventId)?.flags.ghost === true);
    const rest = planned.filter((e) => p.timeline.events.find((x) => x.id === e.eventId)?.flags.ghost === false);
    expect(ghost.length).toBeGreaterThan(0);
    expect(rest.length).toBeGreaterThan(0);
    for (const g of ghost) for (const r of rest) expect(g.velocity).toBeLessThan(r.velocity);
  });

  test("DEAD_MAX_SECONDS is 60 ms", () => {
    expect(DEAD_MAX_SECONDS).toBe(0.06);
  });
});

describe("clicks", () => {
  test("without a timeline the metronome's own tempo drives it: 4/4 at 120 clicks at 0, 0.5, 1.0, 1.5 s", () => {
    const metronome = resolveMetronome({ bpm: 120, beatsPerBar: 4 });
    const sources: AudioSources = { metronome, speed: 1 };
    const events = clickEvents(sources, { t0: 0, t1: 2 });
    expect(events.map((e) => e.time)).toEqual([0, 0.5, 1, 1.5]);
    expect(events.map((e) => e.level)).toEqual(["accent", "normal", "normal", "normal"]);
    expect(events.every((e) => e.voice === "click" && e.duration > 0)).toBe(true);
    expect(events[0]?.velocity).toBeGreaterThan(events[1]?.velocity ?? 1);
    expect(planWindow(sources, 0, 2)).toEqual(events);
  });

  test("speed 0.5 stretches the metronome's times; count-in clicks are at negative times", () => {
    const sources: AudioSources = { metronome: resolveMetronome({ bpm: 120, countInBars: 1 }), speed: 0.5 };
    const events = clickEvents(sources, { t0: -4, t1: 2 });
    expect(events.map((e) => e.time)).toEqual([-4, -3, -2, -1, 0, 1]);
    expect(clickEvents(sources, { t0: 0, t1: 2 }).map((e) => e.time)).toEqual([0, 1]);
  });

  test("a window deep into the piece is found without walking from the start", () => {
    const sources: AudioSources = { metronome: resolveMetronome({ bpm: 120, beatsPerBar: 4 }), speed: 1 };
    const events = clickEvents(sources, { t0: 1000, t1: 1002 });
    expect(events.map((e) => e.time)).toEqual([1000, 1000.5, 1001, 1001.5]);
    expect(events[0]?.level).toBe("accent");
  });

  test("inaudible clicks (silent bars, silent level) are not planned", () => {
    const sources: AudioSources = {
      metronome: resolveMetronome({ bpm: 120, beatsPerBar: 4, silentBars: { play: 1, mute: 1 } }),
      speed: 1,
    };
    // Bar 1: 0 to 2 s audible; bar 2: 2 to 4 s silent; bar 3: 4 to 6 s audible.
    expect(clickEvents(sources, { t0: 0, t1: 6 }).map((e) => e.time)).toEqual([0, 0.5, 1, 1.5, 4, 4.5, 5, 5.5]);
    const levels = resolveMetronome({ bpm: 120, levels: ["accent", "silent", "normal", "soft"] });
    expect(clickEvents({ metronome: levels, speed: 1 }, { t0: 0, t1: 2 }).map((e) => e.level)).toEqual([
      "accent",
      "normal",
      "soft",
    ]);
  });

  test("the timer stops the click", () => {
    const sources: AudioSources = { metronome: resolveMetronome({ bpm: 120, timerSeconds: 1 }), speed: 1 };
    expect(clickEvents(sources, { t0: 0, t1: 10 }).map((e) => e.time)).toEqual([0, 0.5]);
  });

  test("with a timeline the timeline wins: clicks follow its tempo map and bars, not bpm or beatsPerBar", () => {
    const p = prepare("tempo-change");
    const metronome = resolveMetronome({ bpm: 400, beatsPerBar: 7, countInBars: 0 });
    const events = clickEvents({ timeline: p.timeline, metronome, speed: 1 }, { t0: 0, t1: 100 });
    // Bar 0 at 60 bpm (4 s), bar 1 at 120 bpm (2 s), 4/4.
    expect(events.map((e) => e.time)).toEqual([0, 1, 2, 3, 4, 4.5, 5, 5.5]);
    expect(events.map((e) => e.level)).toEqual([
      "accent",
      "normal",
      "normal",
      "normal",
      "accent",
      "normal",
      "normal",
      "normal",
    ]);
  });

  test("with a timeline, subdivision and swing still apply", () => {
    const p = prepare("tempo-change");
    const metronome = resolveMetronome({ subdivision: 2, swing: 66, countInBars: 0 });
    const events = clickEvents({ timeline: p.timeline, metronome, speed: 1 }, { t0: 0, t1: 2 });
    expect(events).toHaveLength(4);
    [0, 0.66, 1, 1.66].forEach((t, i) => expect(must(events[i]).time).toBeCloseTo(t, 9));
  });

  test("with a timeline, silent bars count the timeline's bars and the count-in comes before tick 0", () => {
    const p = prepare("tempo-change");
    const metronome = resolveMetronome({ silentBars: { play: 1, mute: 1 }, countInBars: 1 });
    const events = clickEvents({ timeline: p.timeline, metronome, speed: 1 }, { t0: -10, t1: 100 });
    // Count-in bar (4 s at the first tempo) at -4 to 0; bar 1 audible; bar 2 (the 120 bpm bar) silent.
    expect(events.map((e) => e.time)).toEqual([-4, -3, -2, -1, 0, 1, 2, 3]);
  });
});

describe("backing: drums and bass", () => {
  const tempo120: TempoMap = { points: [{ tick: 0, bpm: 120, seconds: 0 }] };

  test("drum hits and bass notes become timed events at the tempo and speed", () => {
    const sources: AudioSources = { backing: backingPlan(), tempo: tempo120, speed: 1 };
    const drums = drumEvents(sources, { t0: 0, t1: 100 });
    expect(drums.map((d) => [d.time, d.piece, d.velocity])).toEqual([
      [0, "kick", 1],
      [0, "hat", 0.5],
      [0.5, "snare", 0.75],
      [1, "kick", 0.8],
      [1.5, "snare", 0.75],
      [2, "kick", 1],
      [2.75, "hat", 0.5],
      [3.5, "snare", 0.95],
    ]);
    const bass = bassEvents(sources, { t0: 0, t1: 100 });
    expect(bass.map((b) => [b.time, b.duration, b.midi, b.velocity])).toEqual([
      [0, 1, 40, 0.9],
      [1, 1, 43, 0.75],
      [2, 2, 45, 0.75],
    ]);
    const half = bassEvents({ ...sources, speed: 0.5 }, { t0: 0, t1: 100 });
    expect(half.map((b) => [b.time, b.duration, b.midi])).toEqual([
      [0, 2, 40],
      [2, 2, 43],
      [4, 4, 45],
    ]);
  });

  test("a six-note down strum yields six staggered events; an up strum keeps the plan's pitch order", () => {
    const sources: AudioSources = { backing: backingPlan(), tempo: tempo120, speed: 1 };
    const all = compingEvents(sources, { t0: 0, t1: 100 });
    const down = all.slice(0, 6);
    expect(down.map((e) => e.strumIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(down.map((e) => e.midi)).toEqual([40, 47, 52, 56, 59, 64]);
    for (let i = 1; i < down.length; i++) {
      expect(must(down[i]).time).toBeGreaterThan(must(down[i - 1]).time);
    }
    expect(down.map((e) => e.time)).toEqual([0, 0.012, 0.024, 0.036, 0.048, 0.06].map((t) => expect.closeTo(t, 9)));
    expect(down.every((e) => e.velocity === 0.8 && e.voice === "comping")).toBe(true);
    expect(must(down[0]).duration).toBeCloseTo(0.5, 9);
    expect(must(down[5]).time + must(down[5]).duration).toBeCloseTo(0.5, 9);
    const up = all.filter((e) => e.time >= 1 && e.time < 1.5);
    expect(up.map((e) => [e.strumIndex, e.midi])).toEqual([
      [0, 64],
      [1, 59],
      [2, 56],
      [3, 52],
    ]);
    // The spread scales with speed like every note time.
    const half = compingEvents({ ...sources, speed: 0.5 }, { t0: 0, t1: 100 }).slice(0, 6);
    expect(must(half[5]).time).toBeCloseTo(0.12, 9);
    expect(compingEvents({ backing: backingPlan(), speed: 1 }, { t0: 0, t1: 100 })).toEqual([]);
  });

  test("a staggered note belongs to the window that contains its own start", () => {
    const sources: AudioSources = { backing: backingPlan(), tempo: tempo120, speed: 1 };
    const early = compingEvents(sources, { t0: -1, t1: 0.03 });
    const late = compingEvents(sources, { t0: 0.03, t1: 1 });
    expect(early.map((e) => e.strumIndex)).toEqual([0, 1, 2]);
    expect(late.slice(0, 3).map((e) => e.strumIndex)).toEqual([3, 4, 5]);
  });

  test("backing uses the timeline's tempo unless `tempo` is given, and plans nothing with neither", () => {
    const p = prepare("tempo-change");
    const plan = backingPlan();
    const viaTimeline = drumEvents({ timeline: p.timeline, backing: plan, speed: 1 }, { t0: 0, t1: 100 });
    expect(viaTimeline.find((d) => d.piece === "snare")?.time).toBe(1);
    const override = drumEvents({ timeline: p.timeline, backing: plan, tempo: tempo120, speed: 1 }, { t0: 0, t1: 100 });
    expect(override.find((d) => d.piece === "snare")?.time).toBe(0.5);
    expect(drumEvents({ backing: plan, speed: 1 }, { t0: 0, t1: 100 })).toEqual([]);
    expect(bassEvents({ backing: plan, speed: 1 }, { t0: 0, t1: 100 })).toEqual([]);
  });

  test("planWindow with no sources plans nothing; every voice is time sorted", () => {
    expect(planWindow({ speed: 1 }, 0, 10)).toEqual([]);
    const p = prepare("blues-12bar-bm");
    const sources: AudioSources = {
      timeline: p.timeline,
      metronome: resolveMetronome({}),
      backing: backingPlan(),
      speed: 1,
    };
    const events = planWindow(sources, 0, 20);
    const voices = new Set(events.map((e) => e.voice));
    expect([...voices].sort()).toEqual(["bass", "click", "comping", "drum", "guitar"]);
    expect(planWindow(sources, 0, 20)).toEqual(events);
  });
});
