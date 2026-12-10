import { describe, expect, it } from "vitest";
import { planWindow } from "@gt/audioplan";
import type { AudioEvent, AudioSources, MetronomeConfig } from "@gt/contracts";
import { ticksToSeconds } from "@gt/timeline";
import {
  HIDDEN_LOOKAHEAD_SECONDS,
  LOOKAHEAD_SECONDS,
  SCHEDULER_TICK_MS,
  START_LEAD_SECONDS,
  createScheduler,
  type SchedulePlan,
} from "../../src/transport";
import { FakeWorld, RecordingSink, fixture } from "./harness";

const CLICKS: MetronomeConfig = {
  bpm: 100,
  beatsPerBar: 4,
  beatUnit: "quarter",
  subdivision: 1,
  swing: 50,
  levels: ["accent", "normal", "normal", "normal"],
  countInBars: 0,
};

function setup(sources: (t: ReturnType<typeof fixture>["timeline"]) => AudioSources, name = "blues-12bar-bm") {
  const world = new FakeWorld();
  const sink = new RecordingSink(world.now);
  const { timeline } = fixture(name);
  const scheduler = createScheduler({
    now: world.now,
    setInterval: world.setInterval,
    clearInterval: world.clearInterval,
    isHidden: () => world.hidden,
    sink,
  });
  const src = sources(timeline);
  const plan: SchedulePlan = { sources: src, origin: world.now() + START_LEAD_SECONDS, from: 0 };
  return { world, sink, scheduler, timeline, sources: src, plan };
}

describe("scheduler constants (02 section 7)", () => {
  it("ticks every 25 ms with 100 to 150 ms of lookahead, 2 s when hidden", () => {
    expect(SCHEDULER_TICK_MS).toBe(25);
    expect(LOOKAHEAD_SECONDS).toBeGreaterThanOrEqual(0.1);
    expect(LOOKAHEAD_SECONDS).toBeLessThanOrEqual(0.15);
    expect(HIDDEN_LOOKAHEAD_SECONDS).toBe(2);
  });

  it("registers one 25 ms interval while running and none after stop", () => {
    const { world, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    expect(scheduler.running).toBe(true);
    expect(world.intervalPeriods()).toEqual([25]);
    scheduler.stop();
    expect(scheduler.running).toBe(false);
    expect(world.intervalPeriods()).toEqual([]);
  });
});

describe("windows join without a gap or a duplicate (AP-1 at runtime level)", () => {
  const cases: { name: string; fixture: string; build: (t: ReturnType<typeof fixture>["timeline"]) => AudioSources; seconds: number }[] = [
    { name: "speed 1", fixture: "blues-12bar-bm", build: (timeline) => ({ timeline, speed: 1 }), seconds: 26 },
    { name: "speed 0.5", fixture: "bend-full", build: (timeline) => ({ timeline, speed: 0.5 }), seconds: 10 },
    {
      name: "with clicks",
      fixture: "blues-12bar-bm",
      build: (timeline) => ({ timeline, speed: 0.75, metronome: CLICKS }),
      seconds: 12,
    },
    {
      name: "inside a two-bar loop",
      fixture: "blues-12bar-bm",
      build: (timeline) => ({ timeline, speed: 1, loop: { a: 7680, b: 15360 } }),
      seconds: 14,
    },
  ];

  for (const c of cases) {
    it(`${c.name}: every tick's window together equal one planWindow over the planned span`, () => {
      const { world, sink, scheduler, sources, plan } = setup(c.build, c.fixture);
      scheduler.start(plan);
      world.seconds(c.seconds);
      const handed = sink.handedOver().map((h) => h.event);
      const covered = scheduler.scheduledUntil() - plan.origin;
      const expected = planWindow(sources, 0, covered);
      expect(handed.length).toBeGreaterThan(5);
      expect(handed).toEqual(expected);
    });
  }

  it("never hands the sink an event that has already started more than 20 ms ago", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(12);
    expect(sink.handedOver().length).toBeGreaterThan(10);
    expect(sink.late).toEqual([]);
  });

  it("after a stall (a busy thread) plans from the current position: nothing late, nothing twice", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1);
    world.stall(1500);
    world.seconds(3);
    const handed = sink.handedOver();
    expect(sink.late).toEqual([]);
    const keys = handed.map((h) => `${h.event.time}/${h.event.voice}/${h.event.voice === "guitar" ? h.event.eventId : ""}`);
    expect(new Set(keys).size).toBe(keys.length);
    // The stall swallowed events that fell inside it; the rest are intact and in order.
    const times = handed.map((h) => h.event.time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("lookahead", () => {
  it("keeps 125 ms planned ahead after every tick while the page is visible", () => {
    const { world, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    for (let i = 0; i < 80; i++) {
      world.advance(SCHEDULER_TICK_MS);
      const ahead = scheduler.scheduledUntil() - world.now();
      expect(ahead).toBeGreaterThanOrEqual(0.1);
      expect(ahead).toBeLessThanOrEqual(0.15);
    }
    expect(scheduler.lookahead()).toBe(LOOKAHEAD_SECONDS);
  });

  it("plans 2 s ahead while the page is hidden and goes back to the short lookahead when visible", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(0.5);
    world.hidden = true;
    world.advance(SCHEDULER_TICK_MS);
    expect(scheduler.lookahead()).toBe(HIDDEN_LOOKAHEAD_SECONDS);
    expect(scheduler.scheduledUntil() - world.now()).toBeCloseTo(2, 6);
    world.seconds(1);
    expect(scheduler.scheduledUntil() - world.now()).toBeCloseTo(2, 6);
    world.hidden = false;
    world.seconds(3);
    expect(scheduler.lookahead()).toBe(LOOKAHEAD_SECONDS);
    const ahead = scheduler.scheduledUntil() - world.now();
    expect(ahead).toBeGreaterThanOrEqual(0.1);
    expect(ahead).toBeLessThanOrEqual(0.15);
    // Still one stream: nothing dropped or doubled across the switches.
    const handed = sink.handedOver().map((h) => h.event);
    const { timeline } = fixture("blues-12bar-bm");
    expect(handed).toEqual(planWindow({ timeline, speed: 1 }, 0, scheduler.scheduledUntil() - plan.origin));
  });
});

describe("stop and restart", () => {
  it("stop cancels what has not started, once, at the current time, and schedules nothing afterwards", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1);
    const stoppedAt = world.now();
    scheduler.stop();
    const cancels = sink.calls.filter((c) => c.kind === "cancelAfter");
    expect(cancels).toEqual([{ kind: "cancelAfter", at: stoppedAt, time: stoppedAt }]);
    expect(sink.voices.every((v) => v.start < stoppedAt)).toBe(true);
    const calls = sink.calls.length;
    world.seconds(2);
    expect(sink.calls.length).toBe(calls);
  });

  it("stop with cut none leaves everything scheduled alone", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1);
    const before = sink.voices.length;
    scheduler.stop("none");
    expect(sink.calls.filter((c) => c.kind !== "schedule")).toEqual([]);
    expect(sink.voices.length).toBe(before);
  });

  it("stop with cut all silences everything from now", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1);
    scheduler.stop("all");
    expect(sink.calls.filter((c) => c.kind === "stopAll").length).toBe(1);
  });

  it("a restart with a new plan cancels the old plan's unstarted events and plans from the new position", () => {
    const { world, sink, scheduler, timeline, plan } = setup((t) => ({ timeline: t, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1.2);
    const now = world.now();
    // Jump to bar 4: playback time 6 s now sounds at `now`.
    const fromSeconds = ticksToSeconds(timeline.tempo, timeline.bars[4]?.startTick ?? 0);
    const next: SchedulePlan = { ...plan, origin: now - fromSeconds, from: fromSeconds };
    scheduler.start(next, "all");
    world.seconds(2);
    const oldAhead = sink.voices.filter((v) => v.origin === plan.origin && v.start >= now);
    expect(oldAhead).toEqual([]);
    const fresh = sink.voices.filter((v) => v.origin === next.origin);
    expect(fresh.length).toBeGreaterThan(0);
    expect(Math.min(...fresh.map((v) => v.event.time))).toBeGreaterThanOrEqual(fromSeconds);
    expect(sink.late).toEqual([]);
  });

  it("plans nothing before the plan's own start (a start in the future waits)", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    const origin = world.now() + 1;
    scheduler.start({ ...plan, origin, from: 0 });
    world.advance(500);
    expect(sink.handedOver()).toEqual([]);
    world.advance(700);
    const handed = sink.handedOver();
    expect(handed.length).toBeGreaterThan(0);
    expect(handed.every((h) => h.start >= origin - 1e-9)).toBe(true);
  });

  it("filter drops events and observe sees every batch with its origin", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1, metronome: CLICKS }));
    const seen: { n: number; origin: number }[] = [];
    scheduler.start({
      ...plan,
      filter: (e: AudioEvent) => e.voice === "click",
      observe: (events, origin) => seen.push({ n: events.length, origin }),
    });
    world.seconds(5);
    const handed = sink.handedOver();
    expect(handed.length).toBeGreaterThan(3);
    expect(handed.every((h) => h.event.voice === "click")).toBe(true);
    expect(seen.reduce((n, s) => n + s.n, 0)).toBe(handed.length);
    expect(seen.every((s) => s.origin === plan.origin)).toBe(true);
  });

  it("dispose stops the timer", () => {
    const { world, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    scheduler.dispose();
    expect(world.pending().intervals).toBe(0);
    expect(scheduler.running).toBe(false);
  });
});
