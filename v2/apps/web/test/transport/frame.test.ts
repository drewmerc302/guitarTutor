import { describe, expect, it, vi } from "vitest";
import type { Viewport } from "@gt/contracts";
import { frameAt, viewportFor } from "@gt/lens";
import { nextGroup, positionAt } from "@gt/timeline";
import { CLOCK_FORWARD_SLACK_SECONDS, CLOCK_REBASE_THRESHOLD_SECONDS, createRuntime, type Runtime, type RuntimeSnapshot } from "../../src/transport";
import { FakeWorld, RecordingSink, fixture, rig } from "./harness";

const BLUES = "blues-12bar-bm";

interface Seen {
  snap: RuntimeSnapshot;
  /** Context time when the snapshot was published. */
  ctx: number;
  /** `performance.now()` when the snapshot was published, ms. */
  perf: number;
}

function watch(r: { runtime: Runtime; world: FakeWorld }): Seen[] {
  const seen: Seen[] = [];
  r.runtime.subscribe(() => seen.push({ snap: r.runtime.getSnapshot(), ctx: r.world.now(), perf: r.world.perf }));
  return seen;
}

describe("the published position is the visual clock through positionAt (J25)", () => {
  for (const offset of [-300, 0, 300]) {
    it(`offset ${offset} ms: tick = positionAt(state, clock - output latency - offset)`, () => {
      const r = rig(BLUES, { latencyOffsetMs: offset });
      r.world.latency = 0.03;
      const seen = watch(r);
      r.runtime.play();
      r.world.seconds(2.5);
      const playing = seen.filter((s) => s.snap.playing);
      expect(playing.length).toBeGreaterThan(100);
      for (const { snap, ctx } of playing) {
        const visual = ctx - 0.03 - offset / 1000;
        expect(snap.audioTime).toBeCloseTo(ctx, 9);
        expect(snap.visualTime).toBeCloseTo(visual, 9);
        expect(snap.position.tick).toBeCloseTo(positionAt(snap.transport, visual).tick, 6);
      }
      // The position really moves: the last frame is far past the first.
      const last = playing.at(-1)?.snap.position.tick ?? 0;
      expect(last).toBeGreaterThan(1000);
    });
  }

  it("maps the rAF timestamp to context time: a callback that ran late reads the clock back to the frame start", () => {
    const world = new FakeWorld();
    const sink = new RecordingSink(world.now);
    const deps = world.deps(sink);
    const runtime = createRuntime({ ...deps, clock: { ...deps.clock, perfNow: () => world.perf + 5 } }, fixture(BLUES));
    const seen = watch({ runtime, world });
    runtime.play();
    world.seconds(1);
    const frames = seen.filter((s) => s.snap.playing);
    expect(frames.some((s) => Math.abs(s.snap.audioTime - (s.ctx - 0.005)) < 1e-9)).toBe(true);
    for (const { snap } of frames) expect(snap.visualTime).toBeCloseTo(snap.audioTime - 0.04, 9);
  });

  it("an offset of +100 ms puts the published tick 100 ms of ticks behind offset 0 at the same context time", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(2);
    r.runtime.setLatencyOffsetMs(100);
    r.world.seconds(0.5);
    const { snap } = seen.at(-1) ?? { snap: r.runtime.getSnapshot() };
    expect(snap.settings.latencyOffsetMs).toBe(100);
    const atZero = positionAt(snap.transport, snap.audioTime - 0.04).tick;
    // 120 bpm: 1920 ticks per second at speed 1.
    expect(atZero - snap.position.tick).toBeCloseTo(0.1 * 1920, 3);
  });
});

describe("the audio clock is smoothed between audio callbacks (M3)", () => {
  /** Ticks of the moving frames published while playing. */
  const frameTicks = (seen: Seen[]): number[] => seen.filter((s) => s.snap.playing && s.snap.position.tick > 0).map((s) => s.snap.position.tick);
  const stats = (xs: number[]): { mean: number; std: number } => {
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return { mean, std: Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) };
  };

  it("exports a re-base threshold of a few milliseconds", () => {
    expect(CLOCK_REBASE_THRESHOLD_SECONDS).toBeGreaterThanOrEqual(0.003);
    expect(CLOCK_REBASE_THRESHOLD_SECONDS).toBeLessThanOrEqual(0.015);
  });

  it("with a context clock that steps once per audio callback (5.33 ms) the per-frame tick delta has a deviation under 1% of its mean", () => {
    const world = new FakeWorld();
    world.quantum = 0.00533;
    const r = rig(BLUES, undefined, world);
    const seen = watch(r);
    r.runtime.play();
    // The base settles within a few frames (it creeps up to the latest currentTime); judge the steady state.
    r.world.seconds(1);
    seen.length = 0;
    r.world.seconds(3);
    const ticks = frameTicks(seen);
    expect(ticks.length).toBeGreaterThan(120);
    const deltas = ticks.slice(1).map((t, i) => t - (ticks[i] as number));
    const { mean, std } = stats(deltas);
    // 120 bpm at 60 Hz: 32 ticks a frame.
    expect(mean).toBeCloseTo(32, 0);
    expect(std / mean).toBeLessThan(0.01);
  });

  it("once settled, a stepping clock is not re-based: the smoothed time is a straight line in wall time, and as late as the clock's least stale reading", () => {
    const world = new FakeWorld();
    world.quantum = 0.00533;
    const r = rig(BLUES, undefined, world);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    seen.length = 0;
    r.world.seconds(2);
    const frames = seen.filter((s) => s.snap.playing);
    const times = frames.map((s) => s.snap.audioTime);
    const deltas = times.slice(1).map((t, i) => t - (times[i] as number));
    expect(deltas.length).toBeGreaterThan(100);
    // Frames are 1/60 s apart.
    for (const d of deltas) expect(d).toBeCloseTo(1 / 60, 9);
    // The smoothed time sits on the continuous clock the context clock steps, not a step behind it: the base creeps
    // up to the least stale reading (within the forward slack and the 0.67 ms the frames' phases skip).
    for (const f of frames) expect(Math.abs(f.snap.audioTime - (world.base + f.perf / 1000))).toBeLessThan(CLOCK_FORWARD_SLACK_SECONDS + 0.00067 + 1e-9);
  });

  // N1: a currentTime that steps by more than the re-base threshold (512 frames at 48 kHz are 10.7 ms, 1024 are 21.3 ms)
  // must not make the published time or tick go backward.
  for (const quantum of [0.0107, 0.0213]) {
    it(`a context clock stepping in ${quantum * 1000} ms quanta: the audio time and the tick never go backward over 3 s of play`, () => {
      const world = new FakeWorld();
      world.quantum = quantum;
      const r = rig(BLUES, undefined, world);
      const seen = watch(r);
      r.runtime.play();
      r.world.seconds(3);
      const frames = seen.filter((s) => s.snap.playing);
      expect(frames.length).toBeGreaterThan(150);
      for (let i = 1; i < frames.length; i++) {
        const a = frames[i - 1] as Seen;
        const b = frames[i] as Seen;
        expect(b.snap.audioTime).toBeGreaterThanOrEqual(a.snap.audioTime);
        expect(b.snap.position.tick).toBeGreaterThanOrEqual(a.snap.position.tick);
      }
      expect(frames.at(-1)?.snap.position.tick).toBeGreaterThan(3000);
    });
  }

  it("a context clock stepping in 10.7 ms quanta: the per-frame tick delta has a deviation under 1% of its mean once settled", () => {
    const world = new FakeWorld();
    world.quantum = 0.0107;
    const r = rig(BLUES, undefined, world);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    seen.length = 0;
    r.world.seconds(3);
    const ticks = frameTicks(seen);
    expect(ticks.length).toBeGreaterThan(120);
    const deltas = ticks.slice(1).map((t, i) => t - (ticks[i] as number));
    const { mean, std } = stats(deltas);
    expect(mean).toBeCloseTo(32, 0);
    expect(std / mean).toBeLessThan(0.01);
  });

  it("with 21.3 ms quanta (1024 frame buffers) the tick never goes backward and a frame's delta stays within one frame plus one step", () => {
    // The 1% bound does not hold here: a step above the re-base threshold re-bases the smoothed clock back once per step,
    // and the clamp holds the picture until the clock catches up, so the delta swings from 0 to about 41 ticks around the
    // mean of 32 (std/mean about 0.53, measured). It stays under one frame plus one step of the clock: (16.7 + 21.3) ms, about 73 ticks.
    const world = new FakeWorld();
    world.quantum = 0.0213;
    const r = rig(BLUES, undefined, world);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    seen.length = 0;
    r.world.seconds(3);
    const ticks = frameTicks(seen);
    const deltas = ticks.slice(1).map((t, i) => t - (ticks[i] as number));
    expect(deltas.length).toBeGreaterThan(120);
    expect(Math.min(...deltas)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...deltas)).toBeLessThan(((1000 / 60 + 21.3) / 1000) * 1920);
    expect(stats(deltas).mean).toBeCloseTo(32, 0);
  });

  it("an action's publishNow followed by a frame whose rAF timestamp is earlier than the action's sample does not go backward", () => {
    const world = new FakeWorld();
    const sink = new RecordingSink(world.now);
    const deps = world.deps(sink);
    // perfNow runs 5 ms ahead of the frame timestamps, as when the callback of a frame runs late.
    const runtime = createRuntime({ ...deps, clock: { ...deps.clock, perfNow: () => world.perf + 5 } }, fixture(BLUES));
    const seen = watch({ runtime, world });
    runtime.play();
    world.seconds(1);
    // 14 ms after a frame: the action samples at +19 ms, the next frame's timestamp is +16.7 ms.
    world.advance(world.frameMs - (world.perf % world.frameMs) + 14);
    const frameBefore = seen.length;
    runtime.setLatencyOffsetMs(0);
    const action = runtime.getSnapshot();
    expect(seen.length).toBe(frameBefore + 1);
    world.advance(100);
    const after = seen.slice(frameBefore + 1).filter((s) => s.snap.playing);
    expect(after.length).toBeGreaterThan(3);
    let prev = action.audioTime;
    let prevTick = action.position.tick;
    for (const { snap } of after) {
      expect(snap.audioTime).toBeGreaterThanOrEqual(prev);
      expect(snap.position.tick).toBeGreaterThanOrEqual(prevTick);
      prev = snap.audioTime;
      prevTick = snap.position.tick;
    }
  });

  it("re-bases when the context clock jumps by more than the threshold", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    r.world.skew = 0.05;
    r.world.seconds(0.1);
    const frame = seen.at(-1);
    expect(frame).toBeDefined();
    if (frame === undefined) return;
    expect(Math.abs(frame.snap.audioTime - frame.ctx)).toBeLessThanOrEqual(CLOCK_REBASE_THRESHOLD_SECONDS);
  });

  it("follows a context clock that runs 2% fast: never further than the threshold from currentTime", () => {
    const world = new FakeWorld();
    world.rate = 1.02;
    const r = rig(BLUES, undefined, world);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(3);
    const frames = seen.filter((s) => s.snap.playing);
    expect(frames.length).toBeGreaterThan(150);
    let worst = 0;
    for (const f of frames) worst = Math.max(worst, Math.abs(f.snap.audioTime - f.ctx));
    expect(worst).toBeLessThanOrEqual(CLOCK_REBASE_THRESHOLD_SECONDS + 1e-9);
    // It really re-based: 3 s at 2% is 60 ms of drift, absorbed in steps of about the threshold.
    const times = frames.map((f) => f.snap.audioTime);
    const jumps = times.slice(1).filter((t, i) => t - (times[i] as number) > 1 / 60 + 1e-6).length;
    expect(jumps).toBeGreaterThanOrEqual(5);
  });
});

describe("frame and camera", () => {
  it("the frame is frameAt at the published tick and the camera threads viewportFor with the previous viewport (J30)", () => {
    // The blues with its third bar moved down to fret 1, so the camera has to move and come back.
    const base = fixture(BLUES);
    const third = base.timeline.bars[2] as { startTick: number; endTick: number };
    const events = base.timeline.events.map((e) => (e.fret > 0 && e.tick >= third.startTick && e.tick < third.endTick ? { ...e, fret: 1 } : e));
    const piece = { ...base, timeline: { ...base.timeline, events } };
    const world = new FakeWorld();
    const r = { ...rig(BLUES, undefined, world), runtime: createRuntime(world.deps(new RecordingSink(world.now)), piece) };
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(12);
    const { timeline, track, resolved } = piece;
    let prev: Viewport | undefined;
    const windows = new Set<string>();
    seen.forEach(({ snap }, i) => {
      const tick = Math.max(0, snap.position.tick);
      prev = viewportFor(timeline, tick, "follow", prev);
      expect(snap.camera).toEqual(prev);
      windows.add(`${snap.camera.loFret}-${snap.camera.hiFret}`);
      if (i % 25 === 0) expect(snap.frame).toEqual(frameAt(timeline, track, resolved, tick, { lookahead: "next" }));
    });
    expect(seen.length).toBeGreaterThan(500);
    expect(windows.size).toBeGreaterThanOrEqual(2);
  });

  it("the camera policy full shows the whole neck", () => {
    const r = rig(BLUES);
    r.runtime.setCamera("full");
    r.world.seconds(0.1);
    const { camera } = r.runtime.getSnapshot();
    expect(camera.loFret).toBe(0);
    expect(camera.hiFret).toBe(r.timeline.instrument.frets);
    expect(r.runtime.getSnapshot().settings.camera).toBe("full");
  });

  it("the lookahead setting and the loop reach frameAt", () => {
    const r = rig(BLUES);
    r.runtime.setLookahead("bar");
    r.runtime.setLoop({ fromBar: 2, toBar: 3 });
    r.runtime.seek({ kind: "bar", bar: 2 });
    const snap = r.runtime.getSnapshot();
    expect(snap.settings.lookahead).toBe("bar");
    const { timeline, track, resolved } = r.piece;
    expect(snap.frame).toEqual(
      frameAt(timeline, track, resolved, snap.position.tick, { lookahead: "bar", ...(snap.transport.loop === undefined ? {} : { loop: snap.transport.loop }) }),
    );
    expect(snap.frame.upcoming.length).toBeGreaterThan(0);
  });

  it("during a count-in the position is negative and the frame shows tick 0", () => {
    const r = rig(BLUES, { countIn: 1 });
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    const inCount = seen.filter((s) => s.snap.position.inCountIn && s.snap.position.tick < 0);
    expect(inCount.length).toBeGreaterThan(10);
    for (const { snap } of inCount) expect(snap.frame.tick).toBe(0);
  });
});

describe("publishing", () => {
  it("a listener that throws does not stop the others or the runtime", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const r = rig(BLUES);
      let before = 0;
      let after = 0;
      r.runtime.subscribe(() => before++);
      r.runtime.subscribe(() => {
        throw new Error("a broken panel");
      });
      r.runtime.subscribe(() => after++);
      expect(() => r.runtime.play()).not.toThrow();
      r.world.seconds(0.5);
      expect(before).toBeGreaterThan(20);
      expect(after).toBe(before);
      expect(error).toHaveBeenCalled();
      expect(r.runtime.getSnapshot().position.tick).toBeGreaterThan(0);
    } finally {
      error.mockRestore();
    }
  });

  it("is silent while paused and nothing changed", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.world.seconds(1);
    expect(seen.length).toBe(0);
  });

  it("publishes at once on an action and on a setting change, then falls silent again", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.runtime.seek({ kind: "bar", bar: 3 });
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(r.runtime.getSnapshot().position.bar).toBe(3);
    r.world.seconds(0.5);
    const n = seen.length;
    r.runtime.setLatencyOffsetMs(40);
    expect(seen.length).toBe(n + 1);
    r.world.seconds(1);
    expect(seen.length).toBe(n + 1);
  });

  it("publishes once per frame while playing and stops after pause", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(1);
    expect(seen.length).toBeGreaterThanOrEqual(58);
    expect(seen.length).toBeLessThanOrEqual(64);
    r.runtime.pause();
    r.world.seconds(0.2);
    const n = seen.length;
    r.world.seconds(2);
    expect(seen.length).toBe(n);
  });

  it("step mode: the position plays the group out at nominal tempo and holds, publishing only while it moves", () => {
    const r = rig(BLUES, { mode: "step", speed: 0.5 });
    const seen = watch(r);
    r.runtime.step("forward");
    r.world.seconds(5);
    const ticks = seen.map((s) => s.snap.position.tick);
    const groupTick = r.runtime.getSnapshot().transport.tick;
    const next = nextGroup(r.timeline, groupTick);
    const limit = (r.timeline.groups[next ?? 0]?.tick ?? r.timeline.endTick) - 1;
    expect(ticks.length).toBeGreaterThan(3);
    expect(ticks.every((t, i) => i === 0 || t >= (ticks[i - 1] ?? 0))).toBe(true);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(limit);
    expect(ticks.at(-1)).toBeGreaterThan(groupTick);
    expect(seen.every((s) => !s.snap.playing)).toBe(true);
    const n = seen.length;
    r.world.seconds(3);
    expect(seen.length).toBe(n);
  });
});

describe("fps", () => {
  it("reads 60 over a 60 Hz animation frame loop", () => {
    const r = rig(BLUES);
    r.runtime.play();
    r.world.seconds(2);
    expect(r.runtime.getSnapshot().fps).toBeCloseTo(60, 0);
  });

  it("reads 30 over a 30 Hz loop", () => {
    const world = new FakeWorld();
    world.frameMs = 1000 / 30;
    const r = rig(BLUES, undefined, world);
    r.runtime.play();
    r.world.seconds(2);
    expect(r.runtime.getSnapshot().fps).toBeCloseTo(30, 0);
  });

  it("is measured over the last second only", () => {
    const world = new FakeWorld();
    world.frameMs = 1000 / 20;
    const r = rig(BLUES, undefined, world);
    r.runtime.play();
    r.world.seconds(3);
    world.frameMs = 1000 / 50;
    r.world.seconds(1.5);
    expect(r.runtime.getSnapshot().fps).toBeCloseTo(50, 0);
  });
});

describe("audio-to-visual offset readout", () => {
  // readout = (picture time - heard time) in ms, in context time, where
  // picture time = clock - latency estimate - user offset and heard time comes
  // from getOutputTimestamp (clock minus the stamp's latency):
  // offsetMs = (stamp latency - latency estimate - user offset) in ms.
  const readout = (setup: (w: FakeWorld) => void, offset: number): number => {
    const world = new FakeWorld();
    setup(world);
    const r = rig(BLUES, { latencyOffsetMs: offset }, world);
    r.runtime.play();
    world.seconds(1);
    return r.runtime.getSnapshot().offsetMs;
  };

  it("is 0 when the latency estimate is exact and the offset is 0", () => {
    expect(readout((w) => { w.latency = 0.04; w.stampLatency = 0.04; }, 0)).toBeCloseTo(0, 6);
  });

  it("is minus the user offset when the estimate is exact: the picture trails the sound by that much", () => {
    expect(readout((w) => { w.latency = 0.04; w.stampLatency = 0.04; }, 50)).toBeCloseTo(-50, 6);
    expect(readout((w) => { w.latency = 0.04; w.stampLatency = 0.04; }, -30)).toBeCloseTo(30, 6);
  });

  it("is the estimate's error when it is wrong: a low estimate puts the picture ahead", () => {
    expect(readout((w) => { w.latency = 0.03; w.stampLatency = 0.04; }, 0)).toBeCloseTo(10, 6);
  });

  it("is 0 again when the user offset makes up the estimate's error", () => {
    expect(readout((w) => { w.latency = 0.03; w.stampLatency = 0.04; }, 10)).toBeCloseTo(0, 6);
  });

  it("without getOutputTimestamp it assumes the estimate: minus the offset", () => {
    expect(readout((w) => { w.stampLatency = undefined; }, 0)).toBeCloseTo(0, 6);
    expect(readout((w) => { w.stampLatency = undefined; }, 100)).toBeCloseTo(-100, 6);
  });
});
