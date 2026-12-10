import { describe, expect, it } from "vitest";
import { planWindow } from "@gt/audioplan";
import type { AudioEvent, AudioSources, MetronomeConfig } from "@gt/contracts";
import { ticksToSeconds } from "@gt/timeline";
import { MAX_LATE_SECONDS } from "../../src/audio";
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
    onVisibilityChange: world.onVisibilityChange,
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

  it("after a stall (a busy thread) plans from the current position: nothing late, nothing twice, nothing playable dropped", () => {
    const { world, sink, scheduler, sources, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.seconds(1);
    world.stall(1500);
    // The first tick after the stall comes one period after it.
    const resumed = world.now() + SCHEDULER_TICK_MS / 1000;
    world.seconds(3);
    const handed = sink.handedOver();
    expect(sink.late).toEqual([]);
    const keys = handed.map((h) => `${h.event.time}/${h.event.voice}/${h.event.voice === "guitar" ? h.event.eventId : ""}`);
    expect(new Set(keys).size).toBe(keys.length);
    // The stall swallowed events that fell inside it; the rest are intact and in order.
    const times = handed.map((h) => h.event.time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // An event that started at most MAX_LATE_SECONDS before the first tick back is still playable: it must be handed over.
    const sent = new Set(keys);
    const playable = planWindow(sources, 0, scheduler.scheduledUntil() - plan.origin).filter(
      (e) => plan.origin + e.time >= resumed - MAX_LATE_SECONDS + 1e-6,
    );
    const dropped = playable.filter((e) => !sent.has(`${e.time}/${e.voice}/${e.voice === "guitar" ? e.eventId : ""}`));
    expect(dropped).toEqual([]);
  });

  it("an event 10 ms late after a stall is still handed over (the sink plays up to 20 ms late)", () => {
    // Clicks every 0.6 s from origin = start + 50 ms. A 1.435 s stall after 1 s puts the first tick back at the 2.4 s click + 10 ms.
    const world = new FakeWorld();
    const sink = new RecordingSink(world.now);
    const scheduler = createScheduler({
      now: world.now,
      setInterval: world.setInterval,
      clearInterval: world.clearInterval,
      isHidden: () => world.hidden,
      sink,
    });
    const origin = world.now() + START_LEAD_SECONDS;
    scheduler.start({ sources: { speed: 1, metronome: CLICKS }, origin, from: 0 });
    world.seconds(1);
    world.stall(1435);
    world.seconds(2);
    const late = sink.handedOver().find((h) => Math.abs(h.event.time - 2.4) < 1e-9);
    expect(late).toBeDefined();
    expect(sink.late).toEqual([]);
  });

  it("an event 30 ms late after a stall is not handed over (the sink would drop it)", () => {
    // Same click grid as above: a 1.455 s stall after 1 s puts the first tick back at the 2.4 s click + 30 ms.
    const world = new FakeWorld();
    const sink = new RecordingSink(world.now);
    const scheduler = createScheduler({
      now: world.now,
      setInterval: world.setInterval,
      clearInterval: world.clearInterval,
      isHidden: () => world.hidden,
      sink,
    });
    const origin = world.now() + START_LEAD_SECONDS;
    scheduler.start({ sources: { speed: 1, metronome: CLICKS }, origin, from: 0 });
    world.seconds(1);
    world.stall(1455);
    world.seconds(2);
    expect(sink.handedOver().find((h) => Math.abs(h.event.time - 2.4) < 1e-9)).toBeUndefined();
    expect(sink.handedOver().some((h) => h.event.time > 2.4)).toBe(true);
    expect(sink.late).toEqual([]);
  });
});

describe("hidden page: the switch is immediate (visibilitychange)", () => {
  for (const phase of [0, 5, 10, 15, 20]) {
    it(`no gap in the planned events across the visible-to-hidden switch with timers throttled to 1 s (${phase} ms after a tick)`, () => {
      const { world, sink, scheduler, sources, plan } = setup((timeline) => ({ timeline, speed: 1 }));
      world.throttleHidden = true;
      scheduler.start(plan);
      world.seconds(0.5);
      world.advance(phase);
      world.setHidden(true);
      world.seconds(4);
      const covered = scheduler.scheduledUntil() - plan.origin;
      expect(covered).toBeGreaterThan(4);
      const handed = sink.handedOver().map((h) => h.event);
      expect(handed.length).toBeGreaterThan(8);
      expect(handed).toEqual(planWindow(sources, 0, covered));
      expect(sink.late).toEqual([]);
    });
  }

  it("plans the hidden lookahead at once when the page is hidden, not at the next throttled tick", () => {
    const { world, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    world.throttleHidden = true;
    scheduler.start(plan);
    world.seconds(0.5);
    expect(scheduler.scheduledUntil() - world.now()).toBeLessThan(0.15);
    world.setHidden(true);
    expect(scheduler.scheduledUntil() - world.now()).toBeCloseTo(2, 6);
  });

  it("nothing happens when the page becomes visible again beyond the short lookahead", () => {
    const { world, sink, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    scheduler.start(plan);
    world.setHidden(true);
    world.seconds(1);
    const n = sink.schedules().length;
    world.setHidden(false);
    expect(sink.schedules().length).toBe(n);
    expect(scheduler.lookahead()).toBe(LOOKAHEAD_SECONDS);
  });

  it("removes the visibility listener when stopped and when disposed", () => {
    const { world, scheduler, plan } = setup((timeline) => ({ timeline, speed: 1 }));
    expect(world.visibilityListeners()).toBe(0);
    scheduler.start(plan);
    expect(world.visibilityListeners()).toBe(1);
    scheduler.stop();
    expect(world.visibilityListeners()).toBe(0);
    scheduler.start(plan);
    expect(world.visibilityListeners()).toBe(1);
    scheduler.dispose();
    expect(world.visibilityListeners()).toBe(0);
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
