import { describe, expect, it } from "vitest";
import { positionAt } from "@gt/timeline";
import { FakeWorld, rig, type Rig } from "./harness";

/**
 * 02 section 11, "no jump in position": the published position is continuous
 * across pause, setSpeed and setLoop while playing, whatever the output
 * latency L and the user offset U. The audio re-anchors at the context clock,
 * the picture keeps showing the old state until the visual clock (clock - L -
 * U) reaches the new anchor.
 */

const BLUES = "blues-12bar-bm";
/** Ticks per second at 120 bpm and speed 1. */
const TICKS_PER_SECOND = 1920;
const FRAME_TICKS = TICKS_PER_SECOND / 60;
const LATENCY = 0.2;

type Action = "setSpeed" | "pause" | "setLoop";

const apply = (r: Rig, action: Action): void => {
  if (action === "setSpeed") r.runtime.setSpeed(0.5);
  else if (action === "pause") r.runtime.pause();
  // A loop far ahead of the playhead: no wrap inside the observed window.
  else r.runtime.setLoop({ fromBar: 6, toBar: 7 });
};

/** A rig at latency 0.2 s and offset `offset` ms (the estimate is exact), playing and moving. */
function playing(offset: number): { r: Rig; ticks: number[] } {
  const world = new FakeWorld();
  world.latency = LATENCY;
  world.stampLatency = LATENCY;
  const r = rig(BLUES, { latencyOffsetMs: offset }, world);
  const ticks: number[] = [];
  r.runtime.subscribe(() => ticks.push(r.runtime.getSnapshot().position.tick));
  r.runtime.play();
  world.seconds(1.6);
  expect(r.runtime.getSnapshot().position.tick).toBeGreaterThan(500);
  return { r, ticks };
}

/** The ticks published from the first moving frame on. */
const moving = (ticks: readonly number[]): number[] => ticks.slice(ticks.findIndex((t) => t > 0));

describe("the published position does not jump when the clock re-anchors (02 section 11)", () => {
  for (const offset of [100, -100]) {
    for (const action of ["setSpeed", "pause", "setLoop"] as const) {
      it(`L = 0.2 s, U = ${offset} ms: continuous and monotonic across ${action}`, () => {
        const { r, ticks } = playing(offset);
        const before = r.runtime.getSnapshot().transport;
        apply(r, action);
        const snap = r.runtime.getSnapshot();
        r.world.seconds(1.2);
        const seq = moving(ticks);
        expect(seq.length).toBeGreaterThan(60);
        const steps = seq.slice(1).map((t, i) => t - (seq[i] as number));
        // No step larger than one frame at the faster speed, none backwards.
        expect(Math.max(...steps)).toBeLessThanOrEqual(FRAME_TICKS * 1.01);
        expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
        // Right after the call the picture is still the old state at the visual clock.
        expect(snap.position.tick).toBeCloseTo(positionAt(before, snap.visualTime).tick, 6);
        // The new state takes over: speed 0.5 halves the steps, a pause ends on the tick it paused at.
        if (action === "setSpeed") expect(steps.slice(-20).every((s) => Math.abs(s - FRAME_TICKS / 2) < 0.1)).toBe(true);
        if (action === "pause") {
          expect(seq.at(-1)).toBe(r.runtime.getSnapshot().transport.tick);
          expect(seq.at(-1)).toBeCloseTo(positionAt(before, r.runtime.getSnapshot().transport.anchor.audioTime).tick, 6);
        }
        if (action === "setLoop") expect(r.runtime.getSnapshot().transport.loop).toBeDefined();
      });
    }
  }

  it("a pause holds the tick the old state reached at the new anchor, not the tick of the audio clock", () => {
    const { r } = playing(100);
    const before = r.runtime.getSnapshot().transport;
    const at = r.world.now();
    r.runtime.pause();
    r.world.seconds(1);
    const held = r.runtime.getSnapshot().position.tick;
    expect(held).toBeCloseTo(positionAt(before, at).tick, 6);
    expect(r.runtime.getSnapshot().transport.tick).toBeCloseTo(held, 6);
  });

  it("actions in quick succession inside the latency window chain: the picture stays continuous to the end", () => {
    const { r, ticks } = playing(100);
    r.runtime.setSpeed(0.5);
    r.world.advance(40);
    r.runtime.setLoop({ fromBar: 6, toBar: 7 });
    r.world.advance(40);
    r.runtime.pause();
    r.world.seconds(1.2);
    const seq = moving(ticks);
    const steps = seq.slice(1).map((t, i) => t - (seq[i] as number));
    expect(Math.max(...steps)).toBeLessThanOrEqual(FRAME_TICKS * 1.01);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    // It ends on the tick the pause froze (the old state's tick at the pause's anchor).
    expect(seq.at(-1)).toBe(r.runtime.getSnapshot().transport.tick);
  });

  it("a seek still moves the picture at once (no history kept)", () => {
    const { r } = playing(100);
    r.runtime.seek({ kind: "bar", bar: 8 });
    const target = r.timeline.bars[8]?.startTick ?? 0;
    expect(r.runtime.getSnapshot().position.tick).toBe(target);
    r.world.seconds(0.5);
    expect(r.runtime.getSnapshot().position.tick).toBeGreaterThanOrEqual(target);
  });
});
