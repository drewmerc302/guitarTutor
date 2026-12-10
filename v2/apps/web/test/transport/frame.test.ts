import { describe, expect, it } from "vitest";
import type { Viewport } from "@gt/contracts";
import { frameAt, viewportFor } from "@gt/lens";
import { nextGroup, positionAt } from "@gt/timeline";
import { createRuntime, type Runtime, type RuntimeSnapshot } from "../../src/transport";
import { FakeWorld, RecordingSink, fixture, rig } from "./harness";

const BLUES = "blues-12bar-bm";

interface Seen {
  snap: RuntimeSnapshot;
  /** Context time when the snapshot was published. */
  ctx: number;
}

function watch(r: { runtime: Runtime; world: FakeWorld }): Seen[] {
  const seen: Seen[] = [];
  r.runtime.subscribe(() => seen.push({ snap: r.runtime.getSnapshot(), ctx: r.world.now() }));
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

describe("frame and camera", () => {
  it("the frame is frameAt at the published tick and the camera threads viewportFor with the previous viewport (J30)", () => {
    const r = rig(BLUES);
    const seen = watch(r);
    r.runtime.play();
    r.world.seconds(12);
    const { timeline, track, resolved } = r.piece;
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
