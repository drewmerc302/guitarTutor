import { tabRibbonVM } from "@gt/viewmodels";
import { describe, expect, it } from "vitest";
import { createStableVMs } from "../../src/session/host/stableVMs";
import { fixture } from "../transport/harness";

const { timeline } = fixture("blues-12bar-bm");
const bar = (i: number) => timeline.bars[i];
const start = bar(0)?.startTick ?? 0;
const end = bar(2)?.endTick ?? 0;

describe("stable view-models", () => {
  it("returns the same ribbon bars and glyphs for two ticks inside one window, with the right playhead each time", () => {
    const vms = createStableVMs();
    const a = vms.ribbon(timeline, start, end, undefined, start + 100);
    const b = vms.ribbon(timeline, start, end, undefined, start + 2000);
    expect(b.bars).toBe(a.bars);
    expect(b.glyphs).toBe(a.glyphs);
    expect(a.playheadX).toBeCloseTo(100 / (end - start), 10);
    expect(b.playheadX).toBeCloseTo(2000 / (end - start), 10);
    expect(a.lines).toBe(timeline.instrument.tuning.length);
  });

  it("agrees with tabRibbonVM (the oracle) for several ticks, with and without a loop, from one cached instance", () => {
    const vms = createStableVMs();
    const loop = { a: start, b: bar(1)?.endTick ?? 0 };
    const ticks = [start - 500, start, start + 1, start + 137, (start + end) / 2, end - 1, end, end + 4000];
    for (const l of [undefined, loop]) {
      for (const tick of ticks) {
        expect(vms.ribbon(timeline, start, end, l, tick), `tick ${tick}, loop ${l === undefined ? "none" : "a-b"}`).toEqual(
          tabRibbonVM(timeline, { startTick: start, endTick: end, tick }, l ?? null),
        );
      }
    }
  });

  it("clamps the playhead to 0..1 outside the window", () => {
    const vms = createStableVMs();
    expect(vms.ribbon(timeline, start + 10, end, undefined, start).playheadX).toBe(0);
    expect(vms.ribbon(timeline, start, end, undefined, end + 5000).playheadX).toBe(1);
  });

  it("builds new bars when the window changes", () => {
    const vms = createStableVMs();
    const a = vms.ribbon(timeline, start, end, undefined, start);
    const next = vms.ribbon(timeline, bar(1)?.startTick ?? 0, bar(3)?.endTick ?? 0, undefined, bar(1)?.startTick ?? 0);
    expect(next.bars).not.toBe(a.bars);
    expect(next.glyphs).not.toBe(a.glyphs);
  });

  it("builds new bars when the loop changes, and reuses them for an equal loop", () => {
    const vms = createStableVMs();
    const a = vms.ribbon(timeline, start, end, { a: start, b: bar(1)?.endTick ?? 0 }, start);
    const same = vms.ribbon(timeline, start, end, { a: start, b: bar(1)?.endTick ?? 0 }, start + 50);
    expect(same.bars).toBe(a.bars);
    expect(a.loop).not.toBeNull();
    const none = vms.ribbon(timeline, start, end, undefined, start);
    expect(none.bars).not.toBe(a.bars);
    expect(none.loop).toBeNull();
  });

  it("builds new bars for another timeline", () => {
    const vms = createStableVMs();
    const a = vms.ribbon(timeline, start, end, undefined, start);
    const other = fixture("bend-full").timeline;
    const b = vms.ribbon(other, 0, other.endTick, undefined, 0);
    expect(b.bars).not.toBe(a.bars);
  });

  it("returns the same NeckVM object while the camera, instrument, orientation and handedness do not change", () => {
    const vms = createStableVMs();
    const { instrument } = timeline;
    const a = vms.neck(instrument, 0, 12, "horizontal", "right");
    expect(vms.neck(instrument, 0, 12, "horizontal", "right")).toBe(a);
  });

  it("returns a new NeckVM when the camera, instrument, orientation or handedness changes", () => {
    const vms = createStableVMs();
    const { instrument } = timeline;
    const a = vms.neck(instrument, 0, 12, "horizontal", "right");
    expect(vms.neck(instrument, 5, 17, "horizontal", "right")).not.toBe(a);
    const b = vms.neck(instrument, 0, 12, "horizontal", "right");
    expect(vms.neck(instrument, 0, 12, "vertical", "right")).not.toBe(b);
    const c = vms.neck(instrument, 0, 12, "horizontal", "right");
    expect(vms.neck(instrument, 0, 12, "horizontal", "left")).not.toBe(c);
    const d = vms.neck(instrument, 0, 12, "horizontal", "right");
    expect(vms.neck({ ...instrument }, 0, 12, "horizontal", "right")).not.toBe(d);
  });
});
