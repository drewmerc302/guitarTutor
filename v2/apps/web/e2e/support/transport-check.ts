/**
 * Page-side support for e2e/transport.spec.ts. The spec loads it inside the
 * page through the Vite dev server (`import("/e2e/support/transport-check.ts")`
 * after `page.goto("/")`), so `import.meta.glob`, `?raw` and the engine
 * packages work here; the spec file itself runs in Node and only calls the
 * exported functions and asserts on what they return.
 *
 * Every check runs the real runtime: a real `AudioContext`, the real audio
 * sink (with the generated samples) wrapped by a recorder that passes every
 * call through, the real import, compile and lens pipeline (`prepare` from
 * apps/cli), real `requestAnimationFrame` and timers. Every exported value is
 * an async function returning plain data.
 */

import { planWindow } from "@gt/audioplan";
import type { AudioEvent, GuitarAudioEvent } from "@gt/contracts";
import { positionAt, secondsToTicks, ticksToSeconds } from "@gt/timeline";
import { prepare, type Prepared } from "../../../cli/src/pipeline";
import { createSink, deviceOutputLatency, loadSampleSet, visualAudioTime } from "../../src/audio";
import {
  browserRuntimeDeps,
  createRuntime,
  type Runtime,
  type RuntimeSettings,
  type RuntimeSnapshot,
  type SchedulerSink,
} from "../../src/transport";

const sources = import.meta.glob<string>("../../../../fixtures/*/source.atex", {
  query: "?raw",
  import: "default",
  eager: true,
});
const metas = import.meta.glob<{ track: number; key?: Prepared["key"] }>("../../../../fixtures/*/meta.json", {
  import: "default",
  eager: true,
});

const prepared = new Map<string, Prepared>();

/** The golden pipeline for one fixture. */
function fixture(name: string): Prepared {
  const hit = prepared.get(name);
  if (hit !== undefined) return hit;
  const source = sources[`../../../../fixtures/${name}/source.atex`];
  const meta = metas[`../../../../fixtures/${name}/meta.json`];
  if (source === undefined || meta === undefined) throw new Error(`no fixture ${name}`);
  const p = prepare(new TextEncoder().encode(source), `${name}.atex`, meta.track, meta.key);
  prepared.set(name, p);
  return p;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** One call the sink recorder saw. */
interface Recorded {
  kind: "schedule" | "stopAll" | "cancelAfter";
  /** `ctx.currentTime` when the call was made. */
  at: number;
  origin?: number;
  events?: AudioEvent[];
  time?: number;
}

interface Seen {
  snap: RuntimeSnapshot;
  /** `performance.now()` inside the listener, ms. */
  perf: number;
}

/** A real AudioContext, the real sink and a recorder that passes every call through. */
async function recording() {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  await ctx.resume();
  // The first context of a browser can take a moment before its clock moves; a check must not start before.
  for (let waited = 0; ctx.currentTime < 0.05 && waited < 3000; waited += 10) await sleep(10);
  const set = await loadSampleSet(ctx);
  const sink = createSink(ctx, set);
  const calls: Recorded[] = [];
  const recorder: SchedulerSink = {
    schedule(events, origin, options) {
      calls.push({ kind: "schedule", at: ctx.currentTime, origin, events: [...events] });
      sink.schedule(events, origin, options);
    },
    stopAll(at) {
      calls.push({ kind: "stopAll", at: ctx.currentTime });
      sink.stopAll(at);
    },
    cancelAfter(time) {
      calls.push({ kind: "cancelAfter", at: ctx.currentTime, time });
      sink.cancelAfter(time);
    },
    setMix: (mix) => sink.setMix(mix),
  };
  return { ctx, sink, calls, recorder };
}

/** A runtime on a real AudioContext with a recording pass-through sink. */
async function open(name: string, settings?: Partial<RuntimeSettings>) {
  const p = fixture(name);
  const { ctx, sink, calls, recorder } = await recording();
  const runtime: Runtime = createRuntime(browserRuntimeDeps(ctx, recorder), p, settings);
  const seen: Seen[] = [];
  runtime.subscribe(() => seen.push({ snap: runtime.getSnapshot(), perf: performance.now() }));
  return {
    ctx,
    runtime,
    p,
    calls,
    seen,
    sink,
    latency: () => deviceOutputLatency(ctx),
    async close() {
      runtime.dispose();
      await ctx.close();
    },
  };
}

type Scene = Awaited<ReturnType<typeof open>>;

/** Every guitar event handed to the sink, with its context start time. */
function guitarStarts(calls: readonly Recorded[]): { start: number; origin: number; event: GuitarAudioEvent }[] {
  const out: { start: number; origin: number; event: GuitarAudioEvent }[] = [];
  for (const c of calls) {
    if (c.kind !== "schedule" || c.origin === undefined) continue;
    for (const e of c.events ?? []) if (e.voice === "guitar") out.push({ start: c.origin + e.time, origin: c.origin, event: e });
  }
  return out;
}

const tickOfId = (id: string): number => Number(id.split("/")[0]);

/** Seconds of nominal tempo that a tick distance spans at tick `at`. */
function nominalSeconds(scene: Scene, a: number, b: number): number {
  const map = scene.p.timeline.tempo;
  return ticksToSeconds(map, b) - ticksToSeconds(map, a);
}

// ---------------------------------------------------------------------------
// a. position tracks the visual clock at the tempo map's rate times speed

export interface TrackingReport {
  frames: number;
  seconds: number;
  /** Largest |published tick - positionAt(state, visualTime)| over every frame, ticks. */
  maxTickError: number;
  /** Ticks advanced between the first and the last moving frame. */
  advanced: number;
  /** Ticks the tempo map says the wall clock covered at this speed over the same span. */
  expected: number;
  /** One 60 Hz frame of motion, ticks. */
  frameTicks: number;
  speed: number;
}

/** Plays `seconds` at `speed` and compares the published ticks with `positionAt` and with the wall clock. */
export async function trackingReport(name: string, speed: number, seconds: number): Promise<TrackingReport> {
  const scene = await open(name, { speed });
  try {
    scene.runtime.play();
    await sleep(seconds * 1000);
    const playing = scene.seen.filter((s) => s.snap.playing);
    let maxTickError = 0;
    for (const { snap } of playing) {
      maxTickError = Math.max(maxTickError, Math.abs(snap.position.tick - positionAt(snap.transport, snap.visualTime).tick));
    }
    const moving = playing.filter((s) => s.snap.position.tick > 0);
    const first = moving[0];
    const last = moving.at(-1);
    if (first === undefined || last === undefined) throw new Error("the position never moved");
    const map = scene.p.timeline.tempo;
    const wall = (last.perf - first.perf) / 1000;
    const expected = secondsToTicks(map, ticksToSeconds(map, first.snap.position.tick) + wall * speed) - first.snap.position.tick;
    const frameTicks = secondsToTicks(map, ticksToSeconds(map, first.snap.position.tick) + speed / 60) - first.snap.position.tick;
    return {
      frames: playing.length,
      seconds: wall,
      maxTickError,
      advanced: last.snap.position.tick - first.snap.position.tick,
      expected,
      frameTicks,
      speed,
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// b. audio and visual agree

export interface AgreementReport {
  events: number;
  /** Largest |event tick - transport position when it is heard|, ms of nominal tempo. */
  maxErrorMs: number;
  latencyMs: number;
  offsetMs: number;
}

/**
 * For every guitar event handed to the sink: the transport position at the
 * visual clock reading when the event is heard (context time of its start
 * plus the output latency and the user offset), against the event's tick.
 */
export async function agreementReport(name: string, speed: number, offsetMs: number): Promise<AgreementReport> {
  const scene = await open(name, { speed, latencyOffsetMs: offsetMs });
  try {
    scene.runtime.play();
    // Half speed spreads the notes twice as far apart: watch twice as long.
    await sleep(2200 / speed);
    const state = scene.runtime.getSnapshot().transport;
    const latency = scene.latency();
    const events = guitarStarts(scene.calls);
    let maxErrorMs = 0;
    for (const { start, event } of events) {
      const heardAt = start + latency + offsetMs / 1000;
      const tick = positionAt(state, visualAudioTime(heardAt, latency, offsetMs)).tick;
      maxErrorMs = Math.max(maxErrorMs, Math.abs(nominalSeconds(scene, tickOfId(event.eventId), tick)) * 1000);
    }
    return { events: events.length, maxErrorMs, latencyMs: latency * 1000, offsetMs };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// c. loop

export interface LoopReport {
  /** Published ticks that jumped back from near B to A. */
  wraps: number;
  /** Lowest and highest published tick. */
  minTick: number;
  maxTick: number;
  loop: { a: number; b: number };
  events: number;
  /** Events whose end passes the loop boundary of their pass. */
  crossings: number;
  /** Largest number of times one note was handed to the sink. */
  maxRepeats: number;
}

/** Loops two bars of a fixture until the published ticks have wrapped twice. */
export async function loopReport(name: string, fromBar: number, toBar: number): Promise<LoopReport> {
  const scene = await open(name);
  try {
    scene.runtime.setLoop({ fromBar, toBar });
    scene.runtime.seek({ kind: "bar", bar: fromBar });
    scene.runtime.play();
    const began = performance.now();
    while (performance.now() - began < 16000) {
      await sleep(100);
      if (wrapCount(scene) >= 2 && performance.now() - began > 500) break;
    }
    const state = scene.runtime.getSnapshot().transport;
    const loop = state.loop;
    if (loop === undefined) throw new Error("the loop was not set");
    const map = scene.p.timeline.tempo;
    const aS = ticksToSeconds(map, loop.a);
    const bS = ticksToSeconds(map, loop.b);
    const length = bS - aS;
    const events = guitarStarts(scene.calls);
    let crossings = 0;
    const repeats = new Map<string, number>();
    for (const { event } of events) {
      const pass = event.time < bS ? 0 : Math.floor((event.time - aS) / length);
      if (event.time + event.duration > bS + pass * length + 1e-9) crossings++;
      repeats.set(event.eventId, (repeats.get(event.eventId) ?? 0) + 1);
    }
    const ticks = scene.seen.filter((s) => s.snap.playing).map((s) => s.snap.position.tick);
    return {
      wraps: wrapCount(scene),
      minTick: Math.min(...ticks),
      maxTick: Math.max(...ticks),
      loop: { a: loop.a, b: loop.b },
      events: events.length,
      crossings,
      maxRepeats: Math.max(...repeats.values()),
    };
  } finally {
    await scene.close();
  }
}

/** Published ticks that dropped back by more than half the loop (a wrap from B to A). */
function wrapCount(scene: Scene): number {
  const loop = scene.runtime.getSnapshot().transport.loop;
  if (loop === undefined) return 0;
  const ticks = scene.seen.filter((s) => s.snap.playing).map((s) => s.snap.position.tick);
  let wraps = 0;
  for (let i = 1; i < ticks.length; i++) {
    if ((ticks[i - 1] as number) - (ticks[i] as number) > (loop.b - loop.a) / 2) wraps++;
  }
  return wraps;
}

// ---------------------------------------------------------------------------
// d. step mode

export interface StepRow {
  group: number;
  tick: number;
  groupIds: string[];
  activeIds: string[];
  scheduledIds: string[];
  scheduledVoices: string[];
  scheduleCalls: number;
}

/** Steps forward `steps` times and reports, per step, the group, the active markers and what was scheduled. */
export async function stepReport(name: string, steps: number): Promise<StepRow[]> {
  const scene = await open(name, { mode: "step" });
  try {
    const rows: StepRow[] = [];
    for (let i = 0; i < steps; i++) {
      const before = scene.calls.length;
      scene.runtime.step("forward");
      await sleep(250);
      const snap = scene.runtime.getSnapshot();
      const group = scene.p.timeline.groups[snap.transport.group];
      if (group === undefined) throw new Error("no group");
      const mine = scene.calls.slice(before).filter((c) => c.kind === "schedule");
      const events = mine.flatMap((c) => c.events ?? []);
      rows.push({
        group: snap.transport.group,
        tick: snap.transport.tick,
        groupIds: group.events.map((k) => scene.p.timeline.events[k]?.id as string).sort(),
        activeIds: snap.frame.active.map((m) => m.eventId).sort(),
        scheduledIds: events.flatMap((e) => (e.voice === "guitar" ? [e.eventId] : [])).sort(),
        scheduledVoices: [...new Set(events.map((e) => e.voice))],
        scheduleCalls: mine.length,
      });
    }
    return rows;
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// e. latency offset

export interface OffsetReport {
  /** Published tick minus positionAt at the same context time with no offset, at offset 0. */
  zeroDiffTicks: number;
  /** The same at +100 ms (expected -100 ms of ticks). */
  shiftedDiffTicks: number;
  /** 100 ms of ticks at this tempo. */
  expectedShiftTicks: number;
}

/** Compares the published tick at +100 ms of latency offset with the tick of offset 0 at the same context time. */
export async function offsetShiftReport(name: string): Promise<OffsetReport> {
  const scene = await open(name);
  try {
    scene.runtime.play();
    await sleep(900);
    const latency = scene.latency();
    const diff = (s: RuntimeSnapshot): number =>
      positionAt(s.transport, s.audioTime - latency).tick - s.position.tick;
    const zero = scene.runtime.getSnapshot();
    scene.runtime.setLatencyOffsetMs(100);
    await sleep(200);
    const shifted = scene.runtime.getSnapshot();
    if (shifted.settings.latencyOffsetMs !== 100) throw new Error("the offset was not applied");
    const map = scene.p.timeline.tempo;
    const at = shifted.position.tick;
    return {
      zeroDiffTicks: diff(zero),
      shiftedDiffTicks: diff(shifted),
      expectedShiftTicks: secondsToTicks(map, ticksToSeconds(map, at) + 0.1) - at,
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// f. fps and the offset readout

export interface PerformanceReport {
  fps: number;
  offsetMs: number;
  published: number;
  latencyMs: number;
  hasOutputTimestamp: boolean;
}

/** Plays for `seconds` and reports the runtime's own fps and offset readouts. */
export async function performanceReport(name: string, seconds: number): Promise<PerformanceReport> {
  const scene = await open(name);
  try {
    scene.runtime.play();
    await sleep(seconds * 1000);
    const snap = scene.runtime.getSnapshot();
    return {
      fps: snap.fps,
      offsetMs: snap.offsetMs,
      published: scene.seen.length,
      latencyMs: scene.latency() * 1000,
      hasOutputTimestamp: typeof scene.ctx.getOutputTimestamp === "function",
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// g. pause and seek

export interface PauseSeekReport {
  scheduleCallsAtPause: number;
  scheduleCallsAfterPause: number;
  cancelAfterAtPause: boolean;
  pausedTickHeld: boolean;
  target: number;
  /** Lowest event tick handed to the sink after the seek. */
  firstTickAfterSeek: number;
  eventsAfterSeek: number;
  publishedAfterSeek: number;
}

/** Plays, pauses (scheduling must stop), then seeks to `bar` and plays (scheduling must resume from there). */
export async function pauseSeekReport(name: string, bar: number): Promise<PauseSeekReport> {
  const scene = await open(name);
  try {
    scene.runtime.play();
    await sleep(900);
    scene.runtime.pause();
    const cancelAfterAtPause = scene.calls.some((c) => c.kind === "cancelAfter");
    const scheduleCallsAtPause = scene.calls.filter((c) => c.kind === "schedule").length;
    const pausedTick = scene.runtime.getSnapshot().transport.tick;
    await sleep(700);
    const scheduleCallsAfterPause = scene.calls.filter((c) => c.kind === "schedule").length;
    const pausedTickHeld = scene.runtime.getSnapshot().position.tick === pausedTick;

    const target = scene.p.timeline.bars[bar]?.startTick ?? 0;
    const mark = scene.calls.length;
    scene.runtime.seek({ kind: "bar", bar });
    scene.runtime.play();
    await sleep(700);
    const after = guitarStarts(scene.calls.slice(mark));
    return {
      scheduleCallsAtPause,
      scheduleCallsAfterPause,
      cancelAfterAtPause,
      pausedTickHeld,
      target,
      firstTickAfterSeek: Math.min(...after.map((a) => tickOfId(a.event.eventId))),
      eventsAfterSeek: after.length,
      publishedAfterSeek: Math.round(scene.runtime.getSnapshot().position.tick),
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// h. no jump in position when the clock re-anchors (02 section 11)

export interface ContinuityReport {
  action: string;
  offsetMs: number;
  latencyMs: number;
  /** |published tick right after the call - positionAt(old state, visual time)|, ticks. */
  jumpTicks: number;
  /** What the new state alone would show at that visual time, minus the old state's: the jump the picture used to make, ticks. */
  newStateAheadTicks: number;
  /** One 60 Hz frame of motion at speed 1, ticks. */
  frameTicks: number;
  /** Largest and smallest step between consecutive published ticks from before the call to 1 s after it, ticks. */
  maxStepTicks: number;
  minStepTicks: number;
  frames: number;
}

/**
 * Plays with an output latency L (real) and user offset U, calls `action`
 * while playing, and compares the tick published right after with the old
 * state's `positionAt` at the same visual time.
 */
export async function continuityReport(
  name: string,
  offsetMs: number,
  action: "setSpeed" | "pause" | "setLoop",
): Promise<ContinuityReport> {
  const scene = await open(name, { latencyOffsetMs: offsetMs });
  try {
    scene.runtime.play();
    await sleep(1500);
    const map = scene.p.timeline.tempo;
    const before = scene.runtime.getSnapshot();
    if (before.position.tick <= 0) throw new Error("the position never moved");
    const mark = scene.seen.length - 1;
    if (action === "setSpeed") scene.runtime.setSpeed(0.5);
    else if (action === "pause") scene.runtime.pause();
    else scene.runtime.setLoop({ fromBar: 6, toBar: 7 });
    const after = scene.runtime.getSnapshot();
    const old = positionAt(before.transport, after.visualTime).tick;
    const next = positionAt(after.transport, after.visualTime).tick;
    await sleep(1000);
    const ticks = scene.seen.slice(mark).map((s) => s.snap.position.tick);
    const steps = ticks.slice(1).map((t, i) => t - (ticks[i] as number));
    return {
      action,
      offsetMs,
      latencyMs: scene.latency() * 1000,
      jumpTicks: Math.abs(after.position.tick - old),
      newStateAheadTicks: next - old,
      frameTicks: secondsToTicks(map, ticksToSeconds(map, before.position.tick) + 1 / 60) - before.position.tick,
      maxStepTicks: Math.max(...steps),
      minStepTicks: Math.min(...steps),
      frames: ticks.length,
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// i. the smoothed visual clock

export interface SmoothnessReport {
  /** Frames whose delta is in the statistics. */
  frames: number;
  /** Frames the browser itself delivered irregularly (a rAF interval 25 % off the median), left out of the statistics. */
  irregularFrames: number;
  /** Median rAF interval, ms. */
  frameMs: number;
  /** Mean and standard deviation of the tick advance between consecutive published frames, ticks. */
  meanTicks: number;
  stdTicks: number;
  /** stdTicks / meanTicks. */
  relativeStd: number;
  maxTicks: number;
  minTicks: number;
}

/**
 * Per-frame tick deltas over `seconds` of steady play (after 1.5 s of
 * settling). The rAF timestamp of every published frame is recorded (the
 * runtime's callback is wrapped), and a frame whose interval to the previous one
 * is more than 25 % off the median is left out: a frame the browser delivered
 * late moves the position by the time it really took, which is correct, not
 * judder of the clock.
 */
export async function smoothnessReport(name: string, seconds: number): Promise<SmoothnessReport> {
  const original = window.requestAnimationFrame.bind(window);
  let lastTs = 0;
  window.requestAnimationFrame = (cb) =>
    original((ts) => {
      lastTs = ts;
      cb(ts);
    });
  const scene = await open(name);
  try {
    const frames: { tick: number; ts: number }[] = [];
    scene.runtime.subscribe(() => {
      const snap = scene.runtime.getSnapshot();
      if (snap.playing) frames.push({ tick: snap.position.tick, ts: lastTs });
    });
    scene.runtime.play();
    await sleep(1500);
    const mark = frames.length;
    await sleep(seconds * 1000);
    const recent = frames.slice(mark);
    const intervals = recent.slice(1).map((f, i) => f.ts - (recent[i] as { ts: number }).ts);
    const median = [...intervals].sort((a, b) => a - b)[intervals.length >> 1] as number;
    const deltas: number[] = [];
    intervals.forEach((dt, i) => {
      if (Math.abs(dt - median) <= median * 0.25) deltas.push((recent[i + 1] as { tick: number }).tick - (recent[i] as { tick: number }).tick);
    });
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    const std = Math.sqrt(deltas.reduce((a, b) => a + (b - mean) ** 2, 0) / deltas.length);
    return {
      frames: deltas.length,
      irregularFrames: intervals.length - deltas.length,
      frameMs: median,
      meanTicks: mean,
      stdTicks: std,
      relativeStd: std / mean,
      maxTicks: Math.max(...deltas),
      minTicks: Math.min(...deltas),
    };
  } finally {
    window.requestAnimationFrame = original;
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// j. calibration

export interface CalibrationReport {
  injectedMs: number;
  clicks: number;
  ok: boolean;
  /** The offset `finishCalibration` returned, ms. */
  offsetMs: number;
  latencyMs: number;
  suggestedOffsetMs: number | undefined;
  settingBefore: number;
  settingAfter: number;
  flashes: number;
}

/**
 * Starts the calibration click (no piece), taps at `injectedMs` after every click that has sounded through `tapAt`
 * (DOM-style performance.now timestamps), finishes, and returns what came back.
 */
export async function calibrationReport(injectedMs: number, bpm: number): Promise<CalibrationReport> {
  const { ctx, calls, recorder } = await recording();
  const runtime = createRuntime(browserRuntimeDeps(ctx, recorder), undefined);
  let flashes = 0;
  let flashing = false;
  runtime.subscribe(() => {
    const on = runtime.getSnapshot().flash;
    if (on && !flashing) flashes++;
    flashing = on;
  });
  try {
    const settingBefore = runtime.getSnapshot().settings.latencyOffsetMs;
    runtime.startCalibration({ bpm });
    await sleep(3400);
    // The best sample of (context time - performance time) is the one with the least stale `currentTime`.
    let k = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < 400; i++) {
      k = Math.max(k, ctx.currentTime - performance.now() / 1000);
      if (i % 20 === 0) await sleep(1);
    }
    const perfOf = (contextTime: number): number => (contextTime - k) * 1000;
    const clicks = clickStarts(calls).filter((c) => c + 0.3 < ctx.currentTime);
    const jitter = [-0.004, 0, 0.004];
    clicks.forEach((c, i) => runtime.tapAt(perfOf(c + injectedMs / 1000 + (jitter[i % 3] as number))));
    const result = runtime.finishCalibration();
    return {
      injectedMs,
      clicks: clicks.length,
      ok: result.calibration.ok,
      offsetMs: result.calibration.ok ? result.calibration.offsetMs : Number.NaN,
      latencyMs: deviceOutputLatency(ctx) * 1000,
      suggestedOffsetMs: result.suggestedOffsetMs,
      settingBefore,
      settingAfter: runtime.getSnapshot().settings.latencyOffsetMs,
      flashes,
    };
  } finally {
    runtime.dispose();
    await ctx.close();
  }
}

/** Context start times of the clicks handed to the sink. */
function clickStarts(calls: readonly Recorded[]): number[] {
  const out: number[] = [];
  for (const c of calls) {
    if (c.kind !== "schedule" || c.origin === undefined) continue;
    for (const e of c.events ?? []) if (e.voice === "click") out.push(c.origin + e.time);
  }
  return out;
}

// ---------------------------------------------------------------------------
// k. count-in

export interface CountInReport {
  clicks: number;
  /** positionAt(state, click start).tick of each count-in click. */
  ticks: number[];
  /** Where the clicks should sit: one a beat from the start of the count-in. */
  expectedTicks: number[];
  /** Largest |tick - expected| as nominal milliseconds. */
  maxErrorMs: number;
  /** Latest click start minus the context time tick 0 sounds at, ms (negative: all before tick 0). */
  lastClickBeforeTickZeroMs: number;
  levels: string[];
  firstGuitarAfterTickZero: boolean;
}

/** Plays a one bar count-in and checks where its clicks sit against `positionAt`. */
export async function countInReport(name: string, bars: 1 | 2): Promise<CountInReport> {
  const scene = await open(name, { countIn: bars });
  try {
    scene.runtime.play();
    await sleep(bars * 2000 + 1200);
    const state = scene.runtime.getSnapshot().transport;
    const all = scene.calls.flatMap((c) =>
      c.kind === "schedule" && c.origin !== undefined ? (c.events ?? []).map((e) => ({ start: c.origin! + e.time, event: e })) : [],
    );
    const clicks = all.filter((h) => h.event.voice === "click" && h.event.time < 0);
    const map = scene.p.timeline.tempo;
    const beat = 960;
    const expectedTicks = clicks.map((_, i) => state.anchor.tick + i * beat);
    const ticks = clicks.map((h) => positionAt(state, h.start).tick);
    const tickZeroAt = state.anchor.audioTime + ticksToSeconds(map, -state.anchor.tick);
    const guitar = all.filter((h) => h.event.voice === "guitar").map((h) => h.start);
    return {
      clicks: clicks.length,
      ticks,
      expectedTicks,
      maxErrorMs: Math.max(...ticks.map((t, i) => Math.abs(nominalSeconds(scene, 0, Math.abs(t - (expectedTicks[i] as number)))) * 1000)),
      lastClickBeforeTickZeroMs: (Math.max(...clicks.map((h) => h.start)) - tickZeroAt) * 1000,
      levels: clicks.map((h) => (h.event.voice === "click" ? h.event.level : "")),
      firstGuitarAfterTickZero: guitar.length > 0 && Math.min(...guitar) >= tickZeroAt - 1e-9,
    };
  } finally {
    await scene.close();
  }
}

// ---------------------------------------------------------------------------
// l. hidden page

export interface HiddenReport {
  /** Seconds planned ahead of the clock before the page is hidden, and right after (in the same task as the event). */
  aheadVisibleSeconds: number;
  aheadHiddenSeconds: number;
  /** Events handed over are the start of one `planWindow` stream (no gap, no duplicate). */
  streamIntact: boolean;
  events: number;
  /** Schedule calls after dispose when the page changes visibility again. */
  scheduleCallsAfterDispose: number;
}

/**
 * Hides the page by overriding `document.visibilityState` and dispatching
 * `visibilitychange` (a headless page cannot be backgrounded), through the real
 * `browserRuntimeDeps` listener.
 */
export async function hiddenReport(name: string): Promise<HiddenReport> {
  const scene = await open(name);
  const ahead = (): number => Math.max(...guitarStarts(scene.calls).map((g) => g.start)) - scene.ctx.currentTime;
  const setVisibility = (state: "hidden" | "visible"): void => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  try {
    scene.runtime.play();
    await sleep(700);
    const aheadVisibleSeconds = ahead();
    setVisibility("hidden");
    const aheadHiddenSeconds = ahead();
    await sleep(400);
    setVisibility("visible");
    await sleep(300);
    const handed = guitarStarts(scene.calls).map((g) => g.event);
    const whole = planWindow({ timeline: scene.p.timeline, speed: 1 }, 0, 600).filter((e): e is GuitarAudioEvent => e.voice === "guitar");
    const streamIntact = JSON.stringify(handed) === JSON.stringify(whole.slice(0, handed.length));
    scene.runtime.dispose();
    const before = scene.calls.length;
    setVisibility("hidden");
    await sleep(100);
    return {
      aheadVisibleSeconds,
      aheadHiddenSeconds,
      streamIntact,
      events: handed.length,
      scheduleCallsAfterDispose: scene.calls.length - before,
    };
  } finally {
    delete (document as unknown as { visibilityState?: unknown }).visibilityState;
    await scene.close();
  }
}
