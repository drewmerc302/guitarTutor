import { describe, expect, it } from "vitest";
import { planWindow } from "@gt/audioplan";
import type { AudioEvent, GuitarAudioEvent } from "@gt/contracts";
import { nextGroup, positionAt, prevGroup, ticksToSeconds } from "@gt/timeline";
import { LOOKAHEAD_SECONDS, START_LEAD_SECONDS, createRuntime } from "../../src/transport";
import { FakeWorld, RecordingSink, fixture, guitarVoices, rig, tickOfId } from "./harness";

const BLUES = "blues-12bar-bm";
const isGuitar = (e: AudioEvent): e is GuitarAudioEvent => e.voice === "guitar";

describe("play: the transport bound to the audio clock", () => {
  it("starts START_LEAD_SECONDS after the action and plans from the anchor, the tempo map and the speed", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { speed: 0.5 });
    const t0 = world.now();
    runtime.play();
    world.seconds(0.6);
    const state = runtime.getSnapshot().transport;
    expect(state.playing).toBe(true);
    expect(state.anchor.audioTime).toBeCloseTo(t0 + START_LEAD_SECONDS, 9);
    const origin = state.anchor.audioTime - ticksToSeconds(timeline.tempo, state.anchor.tick) / 0.5;
    const calls = sink.schedules();
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.origin).toBeCloseTo(origin, 9);
    // The first event sounds when the transport says its tick is reached.
    const first = guitarVoices(sink.voices)[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    const hear = positionAt(state, first.start).tick;
    expect(hear).toBeCloseTo(tickOfId((first.event as GuitarAudioEvent).eventId), 4);
  });

  it("does nothing while paused: no timer, no sink calls", () => {
    const { world, sink, runtime } = rig(BLUES);
    world.seconds(1);
    expect(sink.calls).toEqual([]);
    expect(world.pending().intervals).toBe(0);
    expect(runtime.getSnapshot().playing).toBe(false);
  });

  it("keeps the lookahead window the scheduler promises while playing", () => {
    const { world, sink, runtime } = rig(BLUES);
    runtime.play();
    world.seconds(3);
    expect(sink.schedules().length).toBeGreaterThan(3);
    for (const c of sink.schedules()) {
      for (const e of c.events) expect(c.origin + e.time).toBeLessThan(c.at + LOOKAHEAD_SECONDS + 1e-9);
    }
    expect(sink.late).toEqual([]);
  });
});

describe("pause", () => {
  it("cancels what has not started, lets sounding notes release, and stops scheduling", () => {
    const { world, sink, runtime } = rig(BLUES);
    runtime.play();
    world.seconds(1.3);
    const at = world.now();
    runtime.pause();
    expect(runtime.getSnapshot().playing).toBe(false);
    const cancels = sink.calls.filter((c) => c.kind === "cancelAfter");
    expect(cancels.at(-1)).toEqual({ kind: "cancelAfter", at, time: at });
    expect(sink.calls.some((c) => c.kind === "stopAll")).toBe(false);
    expect(sink.voices.every((v) => v.start < at)).toBe(true);
    expect(world.pending().intervals).toBe(0);
    const calls = sink.calls.length;
    // The picture is 40 ms behind the audio clock: it reaches the pause a few frames later (no jump), then holds.
    world.seconds(0.2);
    const tick = runtime.getSnapshot().position.tick;
    expect(tick).toBe(runtime.getSnapshot().transport.tick);
    world.seconds(2);
    expect(sink.calls.length).toBe(calls);
    expect(runtime.getSnapshot().position.tick).toBe(tick);
  });

  it("play after a pause resumes from the paused tick, after a count-in when it is asked for", () => {
    const { world, runtime } = rig(BLUES, { countIn: 1 });
    runtime.play();
    world.seconds(3);
    runtime.pause();
    const tick = runtime.getSnapshot().transport.tick;
    expect(tick).toBeGreaterThan(0);
    runtime.play({ countIn: false });
    expect(runtime.getSnapshot().transport.anchor).toEqual({ tick, audioTime: world.now() + START_LEAD_SECONDS });
    runtime.pause();
    runtime.play();
    expect(runtime.getSnapshot().transport.anchor.tick).toBe(tick);
    expect(runtime.getSnapshot().transport.anchor.audioTime).toBeCloseTo(world.now() + START_LEAD_SECONDS + 2, 9);
  });
});

describe("seek", () => {
  it("while playing replans from the target: silences what was ahead and plans nothing before the target", () => {
    const { world, sink, runtime, timeline } = rig(BLUES);
    runtime.play();
    world.seconds(1);
    const at = world.now();
    runtime.seek({ kind: "bar", bar: 5 });
    expect(sink.calls.filter((c) => c.kind === "stopAll").length).toBe(1);
    const target = timeline.bars[5]?.startTick ?? 0;
    const state = runtime.getSnapshot().transport;
    expect(state.anchor.tick).toBe(target);
    expect(state.anchor.audioTime).toBeCloseTo(at + START_LEAD_SECONDS, 9);
    world.seconds(2);
    const ahead = guitarVoices(sink.voices).filter((v) => v.start >= at);
    expect(ahead.length).toBeGreaterThan(0);
    for (const v of ahead) {
      expect(tickOfId((v.event as GuitarAudioEvent).eventId)).toBeGreaterThanOrEqual(target);
      expect(v.start).toBeGreaterThanOrEqual(state.anchor.audioTime - 1e-9);
      // The plan's clock agrees with the transport's at the moment the note sounds.
      expect(positionAt(state, v.start).tick).toBeCloseTo(tickOfId((v.event as GuitarAudioEvent).eventId), 4);
    }
    const ids = ahead.map((v) => (v.event as GuitarAudioEvent).eventId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(sink.late).toEqual([]);
  });

  it("while paused silences the sink and does not start playing", () => {
    const { world, sink, runtime } = rig(BLUES);
    runtime.seek({ kind: "group", group: 7 });
    expect(runtime.getSnapshot().playing).toBe(false);
    expect(sink.calls.filter((c) => c.kind === "stopAll").length).toBe(1);
    world.seconds(1);
    expect(sink.schedules()).toEqual([]);
  });
});

describe("speed change (TR-2 at runtime level)", () => {
  it("keeps the position and replans with the new origin and no event lost or doubled", () => {
    const { world, sink, runtime, timeline } = rig(BLUES);
    runtime.play();
    world.seconds(1.3);
    const before = runtime.getSnapshot().transport;
    const at = world.now();
    runtime.setSpeed(0.5);
    const after = runtime.getSnapshot().transport;
    expect(after.speed).toBe(0.5);
    expect(positionAt(after, at).tick).toBeCloseTo(positionAt(before, at).tick, 6);
    for (const dt of [0, 0.1, 0.3]) {
      // Afterwards the position runs at half the rate.
      const a = positionAt(after, at + dt).tick;
      const expected = positionAt(before, at).tick + dt * 1920 * 0.5;
      expect(a).toBeCloseTo(expected, 3);
    }
    const origin = at - ticksToSeconds(timeline.tempo, after.anchor.tick) / 0.5;
    world.seconds(1);
    const ahead = sink.voices.filter((v) => v.start >= at);
    expect(ahead.length).toBeGreaterThan(0);
    expect(ahead.every((v) => Math.abs(v.origin - origin) < 1e-9)).toBe(true);
    const mine = ahead.map((v) => v.event);
    const from = ticksToSeconds(timeline.tempo, after.anchor.tick) / 0.5;
    const whole = planWindow({ timeline, speed: 0.5 }, from, from + 60);
    expect(mine).toEqual(whole.slice(0, mine.length));
  });
});

describe("loop", () => {
  const body = { fromBar: 2, toBar: 3 };

  function looped() {
    const r = rig(BLUES);
    r.runtime.setLoop(body);
    r.runtime.seek({ kind: "bar", bar: 2 });
    r.runtime.play();
    r.world.seconds(10);
    return r;
  }

  it("sets the loop from bar indices through the timeline's bar spans", () => {
    const { runtime, timeline } = rig(BLUES);
    runtime.setLoop(body);
    expect(runtime.getSnapshot().transport.loop).toEqual({
      a: timeline.bars[2]?.startTick,
      b: timeline.bars[3]?.endTick,
    });
    runtime.setLoop(null);
    expect(runtime.getSnapshot().transport.loop).toBeUndefined();
  });

  it("schedules no event across B and plays the events after the wrap at A, in agreement with positionAt", () => {
    const { sink, runtime, timeline } = looped();
    const state = runtime.getSnapshot().transport;
    const loop = state.loop;
    expect(loop).toBeDefined();
    if (loop === undefined) return;
    const aS = ticksToSeconds(timeline.tempo, loop.a);
    const bS = ticksToSeconds(timeline.tempo, loop.b);
    const length = bS - aS;
    const guitar = sink.handedOver().filter((h) => isGuitar(h.event));
    expect(guitar.length).toBeGreaterThan(8);
    for (const h of guitar) {
      const playTime = h.event.time;
      const pass = playTime < bS ? 0 : Math.floor((playTime - aS) / length);
      const boundary = bS + pass * length;
      expect(playTime + h.event.duration).toBeLessThanOrEqual(boundary + 1e-9);
      const tick = positionAt(state, h.start).tick;
      const wantS = ticksToSeconds(timeline.tempo, tickOfId((h.event as GuitarAudioEvent).eventId));
      const gotS = ticksToSeconds(timeline.tempo, tick);
      const d = Math.abs(gotS - wantS);
      expect(Math.min(d, Math.abs(d - length))).toBeLessThan(1e-6);
    }
    // At least two wraps were planned: some note plays three times.
    const counts = new Map<string, number>();
    for (const h of guitar) {
      const id = (h.event as GuitarAudioEvent).eventId;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(Math.max(...counts.values())).toBeGreaterThanOrEqual(3);
    expect(sink.late).toEqual([]);
  });

  it("setting a loop while playing replans without a jump", () => {
    const { world, sink, runtime } = rig(BLUES);
    runtime.play();
    world.seconds(5);
    const at = world.now();
    const before = runtime.getSnapshot().transport;
    runtime.setLoop({ fromBar: 3, toBar: 4 });
    const after = runtime.getSnapshot().transport;
    expect(positionAt(after, at).tick).toBeCloseTo(positionAt(before, at).tick, 6);
    expect(sink.calls.some((c) => c.kind === "cancelAfter" && c.time === at)).toBe(true);
    world.seconds(6);
    expect(sink.late).toEqual([]);
  });
});

describe("count-in", () => {
  it("clicks for the count-in bars before tick 0, one per beat, accent first, and not after tick 0 with clicks off", () => {
    const { world, sink, runtime } = rig(BLUES, { countIn: 2 });
    runtime.play();
    world.seconds(7);
    const state = runtime.getSnapshot().transport;
    expect(state.anchor.tick).toBe(-7680);
    const tickZero = state.anchor.audioTime + 4;
    const clicks = sink.handedOver().filter((h) => h.event.voice === "click");
    expect(clicks.length).toBe(8);
    clicks.forEach((c, i) => {
      expect(c.start).toBeCloseTo(state.anchor.audioTime + i * 0.5, 9);
      expect(c.start).toBeLessThan(tickZero);
      if (c.event.voice === "click") expect(c.event.level).toBe(i % 4 === 0 ? "accent" : "normal");
    });
    expect(clicks.at(-1)?.start).toBeCloseTo(tickZero - 0.5, 9);
    const guitar = sink.handedOver().filter((h) => h.event.voice === "guitar");
    expect(guitar.length).toBeGreaterThan(0);
    expect(Math.min(...guitar.map((g) => g.start))).toBeGreaterThanOrEqual(tickZero - 1e-9);
    expect(positionAt(state, state.anchor.audioTime + 1).tick).toBeCloseTo(-7680 + 1920, 6);
    expect(positionAt(state, state.anchor.audioTime + 1).inCountIn).toBe(true);
  });

  it("a one bar count-in is four clicks, and no count-in is none", () => {
    const one = rig(BLUES, { countIn: 1 });
    one.runtime.play();
    one.world.seconds(4);
    expect(one.sink.handedOver().filter((h) => h.event.voice === "click").length).toBe(4);
    const none = rig(BLUES, { countIn: 0 });
    none.runtime.play();
    none.world.seconds(4);
    expect(none.sink.handedOver().filter((h) => h.event.voice === "click").length).toBe(0);
  });

  it("counts in to any bar: a bar of its clicks at the speed set, the picture still there, and none on a loop's later passes", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { countIn: 1, speed: 0.5 });
    runtime.setLoop({ fromBar: 5, toBar: 5 });
    runtime.seek({ kind: "bar", bar: 5 });
    const calls = sink.calls.length;
    const from = world.now();
    runtime.play();
    const start = from + START_LEAD_SECONDS + 4;
    world.seconds(3);
    expect(runtime.getSnapshot()).toMatchObject({ playing: true, countingIn: true, position: { tick: timeline.bars[5]?.startTick, bar: 5, beat: 1 } });
    world.seconds(12);
    expect(runtime.getSnapshot()).toMatchObject({ countingIn: false, position: { bar: 5 } });
    const heard = sink.schedules().filter((c) => sink.calls.indexOf(c) >= calls).flatMap((c) => c.events.map((e) => ({ voice: e.voice, level: e.voice === "click" ? e.level : "", at: c.origin + e.time })));
    const clicks = heard.filter((h) => h.voice === "click");
    expect(clicks.map((c) => c.level)).toEqual(["accent", "normal", "normal", "normal"]);
    clicks.forEach((c, i) => expect(c.at).toBeCloseTo(start - 4 + i, 9));
    expect(Math.min(...heard.filter((h) => h.voice === "guitar").map((h) => h.at))).toBeCloseTo(start, 9);
    expect(sink.late).toEqual([]);
  });

  it("to a later bar: a new speed keeps the clicks to come and the start, a pause ends it where it stood", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { countIn: 1 });
    const sounded = (): number[] => sink.voices.filter((v) => v.event.voice === "click").map((v) => v.start);
    runtime.seek({ kind: "bar", bar: 5 });
    const start = world.now() + START_LEAD_SECONDS + 2;
    runtime.play();
    world.seconds(0.7);
    runtime.setSpeed(0.5);
    expect(runtime.getSnapshot().transport.anchor.audioTime).toBeCloseTo(start, 9);
    world.seconds(2);
    expect(sounded().map((t) => Math.round((start - t) * 1000))).toEqual([2000, 1500, 1000, 500]);
    runtime.seek({ kind: "bar", bar: 5 });
    runtime.pause();
    const before = sounded().length;
    runtime.play();
    world.seconds(0.5);
    runtime.pause();
    world.seconds(6);
    expect(sounded().length).toBe(before + 1);
    expect(runtime.getSnapshot()).toMatchObject({ playing: false, countingIn: false, position: { tick: timeline.bars[5]?.startTick } });
  });

  it("changing the count-in during a count-in neither drops nor doubles its clicks", () => {
    const { world, sink, runtime } = rig(BLUES, { countIn: 2 });
    runtime.play();
    world.seconds(1.2);
    runtime.setCountIn(1);
    world.seconds(6);
    const clicks = sink.handedOver().filter((h) => h.event.voice === "click");
    expect(clicks.length).toBe(8);
    expect(new Set(clicks.map((c) => c.start.toFixed(6))).size).toBe(8);
  });

  it("before every pass of a loop over the whole piece when it is asked for: on the bar line, with nothing cut, until it is turned off", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { countIn: 1, countInEachPass: true });
    runtime.setLoop({ fromBar: 0, toBar: timeline.bars.length - 1 });
    const start = world.now() + START_LEAD_SECONDS;
    const body = ticksToSeconds(timeline.tempo, timeline.endTick);
    const pass = body + 2;
    const places: { at: number; tick: number }[] = [];
    runtime.subscribe(() => places.push({ at: runtime.getSnapshot().visualTime, tick: runtime.getSnapshot().position.tick }));
    runtime.play();
    world.seconds(2 * pass + 3);
    const at = (voice: string): number[] => sink.handedOver().filter((h) => h.event.voice === voice).map((h) => h.start - start);
    const clicks = at("click");
    expect(clicks.length).toBe(12);
    clicks.forEach((c, i) => expect(c).toBeCloseTo(Math.floor(i / 4) * pass + (i % 4) * 0.5, 6));
    const first = at("guitar").filter((t) => t < pass - 1e-6);
    const second = at("guitar").filter((t) => t >= pass - 1e-6 && t < 2 * pass - 1e-6);
    expect(second.length).toBe(first.length);
    second.forEach((t, i) => expect(t - pass).toBeCloseTo(first[i] ?? 0, 6));
    expect(sink.calls.filter((c) => c.kind !== "schedule")).toEqual([]);
    expect(sink.late).toEqual([]);
    // The picture is in the count-in for all of it, and in the music for the rest.
    for (const p of places.filter((x) => x.at > start && x.at < start + 2 * pass)) {
      const into = (p.at - start) % pass;
      if (into > 0.01 && into < pass - 0.01) expect(p.tick < 0, `${into}`).toBe(into < 2);
    }
    // Off in the third pass: it goes round without one, and the music comes again right away.
    runtime.setCountIn(0);
    world.seconds(body + 3);
    expect(at("click").length).toBe(12);
    expect(at("guitar").filter((t) => t >= 3 * pass - 2 - 1e-6 && t < 3 * pass)[0]).toBeCloseTo(3 * pass - 2 + (first[0] ?? 0) - 2, 6);
  });

  it("clicks through playback when the setting is on", () => {
    const { world, sink, runtime } = rig(BLUES, { clicks: true, countIn: 0 });
    runtime.play();
    world.seconds(4);
    const clicks = sink.handedOver().filter((h) => h.event.voice === "click");
    // 120 bpm: one a half second from the first, inside the 4 s plus the lookahead.
    expect(clicks.length).toBeGreaterThanOrEqual(8);
    expect(clicks.length).toBeLessThanOrEqual(9);
    runtime.setClicks(false);
    expect(runtime.getSnapshot().settings.clicks).toBe(false);
    const n = clicks.length;
    world.seconds(3);
    expect(sink.handedOver().filter((h) => h.event.voice === "click").length).toBe(n);
  });
});

describe("step mode (J29)", () => {
  it("a step forward schedules exactly the next group's guitar events at nominal tempo, whatever the speed, and nothing else", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { mode: "step", speed: 0.5 });
    const g = nextGroup(timeline, 0);
    expect(g).toBeDefined();
    if (g === undefined) return;
    const group = timeline.groups[g];
    if (group === undefined) return;
    const t0 = world.now();
    runtime.step("forward");
    const state = runtime.getSnapshot().transport;
    expect(state.tick).toBe(group.tick);
    expect(state.anchor.audioTime).toBeCloseTo(t0 + START_LEAD_SECONDS, 9);
    world.seconds(3);
    const calls = sink.schedules();
    expect(calls.length).toBe(1);
    const seconds = ticksToSeconds(timeline.tempo, group.tick);
    const expected = planWindow({ timeline, speed: 1 }, seconds, seconds + 1e-6);
    expect(expected.length).toBe(group.events.length);
    expect((calls[0]?.events ?? []).filter(isGuitar)).toEqual(expected);
    expect(calls[0]?.events.length).toBe(expected.length);
    for (const h of sink.handedOver()) expect(h.start).toBeCloseTo(state.anchor.audioTime, 9);
    expect(world.pending().intervals).toBe(0);
  });

  it("each step cuts the previous group and plays only its own; back goes to the previous group", () => {
    const { world, sink, runtime, timeline } = rig(BLUES, { mode: "step" });
    runtime.step("forward");
    world.seconds(0.2);
    runtime.step("forward");
    world.seconds(0.2);
    const tick = runtime.getSnapshot().transport.tick;
    expect(sink.calls.filter((c) => c.kind === "stopAll").length).toBe(2);
    runtime.step("back");
    const back = prevGroup(timeline, tick);
    expect(back).toBeDefined();
    const state = runtime.getSnapshot().transport;
    expect(state.tick).toBe(timeline.groups[back ?? 0]?.tick);
    expect(sink.schedules().length).toBe(3);
    const last = sink.schedules().at(-1);
    const ids = (last?.events ?? []).filter(isGuitar).map((e) => e.eventId);
    const want = (timeline.groups[back ?? 0]?.events ?? []).map((i) => timeline.events[i]?.id);
    expect(ids).toEqual(want);
  });

  it("switching to step while playing pauses and cancels what was ahead", () => {
    const { world, sink, runtime } = rig(BLUES);
    runtime.play();
    world.seconds(1);
    const at = world.now();
    runtime.setMode("step");
    expect(runtime.getSnapshot().playing).toBe(false);
    expect(runtime.getSnapshot().settings.mode).toBe("step");
    expect(sink.calls.some((c) => c.kind === "cancelAfter" && c.time === at)).toBe(true);
    expect(world.pending().intervals).toBe(0);
  });
});

describe("end of the piece", () => {
  it("stops at the end and lets every scheduled note play out", () => {
    const { world, sink, runtime, timeline } = rig("bend-full");
    runtime.play();
    world.seconds(6);
    const snap = runtime.getSnapshot();
    expect(snap.playing).toBe(false);
    expect(snap.position.tick).toBe(timeline.endTick);
    expect(world.pending().intervals).toBe(0);
    expect(sink.handedOver().filter((h) => h.event.voice === "guitar").length).toBe(timeline.events.length);
    expect(sink.voices.filter((v) => v.event.voice === "guitar").length).toBe(timeline.events.length);
    expect(sink.calls.some((c) => c.kind === "stopAll" || c.kind === "cancelAfter")).toBe(false);
  });
});

describe("settings", () => {
  it("clamps speed to 0.25..1 and the latency offset to -300..300", () => {
    const { runtime } = rig(BLUES, { speed: 0.1, latencyOffsetMs: 1000 });
    expect(runtime.getSnapshot().settings.speed).toBe(0.25);
    expect(runtime.getSnapshot().settings.latencyOffsetMs).toBe(300);
    runtime.setLatencyOffsetMs(-900);
    runtime.setSpeed(2);
    expect(runtime.getSnapshot().settings.latencyOffsetMs).toBe(-300);
    expect(runtime.getSnapshot().settings.speed).toBe(1);
  });

  it("defaults: metric clock, no count-in, lookahead next, follow camera, no offset, no clicks", () => {
    const { runtime } = rig(BLUES);
    expect(runtime.getSnapshot().settings).toEqual({
      speed: 1,
      mode: "metric",
      countIn: 0,
      lookahead: "next",
      camera: "follow",
      latencyOffsetMs: 0,
      clicks: false,
    });
  });
});

describe("dispose", () => {
  it("stops the timer, the animation frame loop and the sound, and ignores later calls", () => {
    const { world, sink, runtime } = rig(BLUES);
    let published = 0;
    runtime.subscribe(() => published++);
    runtime.play();
    world.seconds(1);
    const at = world.now();
    runtime.dispose();
    expect(world.pending()).toEqual({ intervals: 0, frames: 0 });
    expect(sink.calls.some((c) => c.kind === "stopAll" && c.at === at)).toBe(true);
    const calls = sink.calls.length;
    const n = published;
    runtime.play();
    runtime.seek({ kind: "bar", bar: 3 });
    world.seconds(2);
    expect(sink.calls.length).toBe(calls);
    expect(published).toBe(n);
    expect(world.pending()).toEqual({ intervals: 0, frames: 0 });
  });
});

describe("hidden page", () => {
  it("plans two seconds ahead while hidden, from the same stream", () => {
    const world = new FakeWorld();
    const { sink, runtime, timeline } = rig(BLUES, undefined, world);
    runtime.play();
    world.seconds(0.5);
    world.hidden = true;
    world.seconds(1);
    const ahead = Math.max(...sink.handedOver().map((h) => h.start)) - world.now();
    expect(ahead).toBeGreaterThan(0.5);
    expect(ahead).toBeLessThanOrEqual(2);
    const handed = sink.handedOver().map((h) => h.event);
    expect(handed).toEqual(planWindow({ timeline, speed: 1 }, 0, 100).slice(0, handed.length));
  });

  it("switches at once when the page is hidden: no gap while the timers throttle to 1 s", () => {
    const world = new FakeWorld();
    world.throttleHidden = true;
    const { sink, runtime, timeline } = rig(BLUES, undefined, world);
    runtime.play();
    world.seconds(0.5);
    world.advance(12);
    world.setHidden(true);
    world.seconds(5);
    const handed = sink.handedOver().map((h) => h.event);
    expect(handed.length).toBeGreaterThan(10);
    expect(handed).toEqual(planWindow({ timeline, speed: 1 }, 0, 100).slice(0, handed.length));
    expect(sink.late).toEqual([]);
    // The notes of the first seconds were all handed over before they sounded.
    const sounded = sink.handedOver().filter((h) => h.start < world.now() - 1);
    expect(sounded.length).toBeGreaterThan(5);
    expect(runtime.getSnapshot().playing).toBe(true);
  });

  it("removes the visibility listener on dispose", () => {
    const world = new FakeWorld();
    const { runtime } = rig(BLUES, undefined, world);
    runtime.play();
    expect(world.visibilityListeners()).toBeGreaterThan(0);
    runtime.dispose();
    expect(world.visibilityListeners()).toBe(0);
  });
});

describe("a leading visual clock (negative offset) does not cut the end of the piece", () => {
  it("at latencyOffsetMs -300 every guitar event of bend-full is handed to the sink before the scheduler stops", () => {
    const { world, sink, runtime, timeline } = rig("bend-full", { latencyOffsetMs: -300 });
    runtime.play();
    world.seconds(8);
    const snap = runtime.getSnapshot();
    expect(snap.playing).toBe(false);
    expect(snap.position.tick).toBe(timeline.endTick);
    expect(world.pending().intervals).toBe(0);
    expect(sink.handedOver().filter((h) => h.event.voice === "guitar").length).toBe(timeline.events.length);
    expect(sink.late).toEqual([]);
  });

  it("the last note, 60 ms before the end of the piece, is handed over at -300 ms (the visual end comes 135 ms before the plan reaches it)", () => {
    const world = new FakeWorld();
    const sink = new RecordingSink(world.now);
    const full = fixture("bend-full");
    const last = Math.max(...full.timeline.events.map((e) => tickOfId(e.id)));
    // 120 ticks at 120 bpm: 62.5 ms after the last note starts the piece is over.
    const piece = { ...full, timeline: { ...full.timeline, endTick: last + 120 } };
    const runtime = createRuntime(world.deps(sink), piece, { latencyOffsetMs: -300 });
    runtime.play();
    world.seconds(8);
    expect(runtime.getSnapshot().playing).toBe(false);
    expect(runtime.getSnapshot().position.tick).toBe(last + 120);
    expect(world.pending().intervals).toBe(0);
    expect(sink.handedOver().filter((h) => h.event.voice === "guitar").length).toBe(full.timeline.events.length);
  });

  it("the scheduler keeps running after the picture has reached the end, until the plan covers the audio end", () => {
    const { world, runtime, timeline } = rig("bend-full", { latencyOffsetMs: -300 });
    runtime.play();
    while (runtime.getSnapshot().position.tick < timeline.endTick) world.advance(5);
    expect(world.pending().intervals).toBe(1);
    world.seconds(1);
    expect(world.pending().intervals).toBe(0);
    expect(runtime.getSnapshot().playing).toBe(false);
  });
});

describe("the animation frame loop starts when it is needed (L3)", () => {
  it("a runtime nobody subscribes to or acts on holds no animation frame", () => {
    const { world, runtime } = rig(BLUES);
    expect(world.pending()).toEqual({ intervals: 0, frames: 0 });
    world.seconds(1);
    expect(world.pending().frames).toBe(0);
    runtime.dispose();
  });

  it("the first subscribe starts it", () => {
    const { world, runtime } = rig(BLUES);
    runtime.subscribe(() => undefined);
    expect(world.pending().frames).toBe(1);
    runtime.dispose();
    expect(world.pending().frames).toBe(0);
  });

  it("the first action starts it", () => {
    const { world, runtime } = rig(BLUES);
    runtime.seek({ kind: "bar", bar: 2 });
    expect(world.pending().frames).toBe(1);
    runtime.dispose();
    expect(world.pending().frames).toBe(0);
  });

  it("a setting change starts it", () => {
    const { world, runtime } = rig(BLUES);
    runtime.setLatencyOffsetMs(20);
    expect(world.pending().frames).toBe(1);
    runtime.dispose();
  });

  it("dispose before anything started leaves nothing behind and later calls start nothing", () => {
    const { world, runtime } = rig(BLUES);
    runtime.dispose();
    runtime.subscribe(() => undefined);
    runtime.play();
    expect(world.pending()).toEqual({ intervals: 0, frames: 0 });
  });
});
