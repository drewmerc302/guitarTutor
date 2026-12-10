import { describe, expect, it } from "vitest";
import { START_LEAD_SECONDS, createRuntime, type RuntimeSnapshot } from "../../src/transport";
import { FLASH_SECONDS } from "../../src/transport";
import { FakeWorld, RecordingSink, rig } from "./harness";

/** Context start times of the clicks handed to the sink. */
const clickStarts = (sink: RecordingSink): number[] =>
  sink.handedOver().filter((h) => h.event.voice === "click").map((h) => h.start);

describe("calibration (02 section 5.4: tap to calibrate)", () => {
  it("plays a steady click with no piece loaded: an accent on the downbeat, then normal clicks at the tempo", () => {
    const { world, sink, runtime } = rig(undefined);
    const t0 = world.now();
    runtime.startCalibration({ bpm: 120 });
    expect(runtime.getSnapshot().calibrating).toBe(true);
    world.seconds(5);
    const handed = sink.handedOver();
    expect(handed.length).toBeGreaterThanOrEqual(10);
    expect(handed.every((h) => h.event.voice === "click")).toBe(true);
    const starts = handed.map((h) => h.start);
    expect(starts[0]).toBeCloseTo(t0 + START_LEAD_SECONDS, 9);
    starts.forEach((s, i) => expect(s).toBeCloseTo((starts[0] ?? 0) + i * 0.5, 9));
    handed.forEach((h, i) => {
      if (h.event.voice === "click") expect(h.event.level).toBe(i % 4 === 0 ? "accent" : "normal");
    });
    expect(sink.late).toEqual([]);
  });

  it("returns the offset from the taps and the suggested setting, and leaves the setting alone until it is applied", () => {
    const { world, sink, runtime } = rig(undefined);
    world.latency = 0.04;
    runtime.startCalibration({ bpm: 120 });
    world.seconds(6);
    const clicks = clickStarts(sink).filter((c) => c + 0.2 < world.now());
    expect(clicks.length).toBeGreaterThanOrEqual(8);
    // The taps come 150 ms after each click, with a little jitter either way.
    clicks.forEach((c, i) => runtime.tap(c + 0.15 + [-0.01, 0, 0.01][i % 3]!));
    const result = runtime.finishCalibration();
    expect(result.calibration.ok).toBe(true);
    if (!result.calibration.ok) return;
    expect(result.calibration.offsetMs).toBeCloseTo(150, 6);
    expect(result.calibration.used).toBe(clicks.length);
    // 150 ms measured, 40 ms of it already known to the device: the offset to set is 110.
    expect(result.suggestedOffsetMs).toBeCloseTo(110, 6);
    expect(runtime.getSnapshot().settings.latencyOffsetMs).toBe(0);
    runtime.setLatencyOffsetMs(result.suggestedOffsetMs ?? 0);
    expect(runtime.getSnapshot().settings.latencyOffsetMs).toBeCloseTo(110, 6);
  });

  it("tapAt converts DOM event timestamps (performance.now ms) to context time: taps 150 ms after each click give 150 ms", () => {
    const { world, sink, runtime } = rig(undefined);
    world.latency = 0.04;
    runtime.startCalibration({ bpm: 120 });
    world.seconds(6);
    // The fake world's context clock is base + perf / 1000.
    const perfOf = (contextTime: number): number => (contextTime - world.base) * 1000;
    const clicks = clickStarts(sink).filter((c) => c + 0.2 < world.now());
    expect(clicks.length).toBeGreaterThanOrEqual(8);
    clicks.forEach((c, i) => runtime.tapAt(perfOf(c + 0.15 + [-0.01, 0, 0.01][i % 3]!)));
    const result = runtime.finishCalibration();
    expect(result.calibration.ok).toBe(true);
    if (!result.calibration.ok) return;
    expect(result.calibration.offsetMs).toBeCloseTo(150, 6);
    expect(result.calibration.used).toBe(clicks.length);
    expect(result.suggestedOffsetMs).toBeCloseTo(110, 6);
    expect(runtime.getSnapshot().settings.latencyOffsetMs).toBe(0);
  });

  it("tapAt maps through the same clock as the frame loop: a tap stamped now is context time now", () => {
    const { world, sink, runtime } = rig(undefined);
    runtime.startCalibration({ bpm: 120 });
    world.seconds(3);
    const clicks = clickStarts(sink).filter((c) => c + 0.2 < world.now());
    // A tap stamped at the moment of a click's context time is no offset at all.
    for (const c of clicks) runtime.tapAt((c - world.base) * 1000);
    const result = runtime.finishCalibration();
    expect(result.calibration.ok && result.calibration.offsetMs).toBeCloseTo(0, 6);
  });

  it("taps outside a calibration are ignored", () => {
    const { world, runtime } = rig(undefined);
    runtime.tapAt(world.perf);
    runtime.tap(world.now());
    expect(runtime.finishCalibration().calibration).toEqual({ ok: false, reason: "no-clicks" });
  });

  it("clamps a suggestion beyond the range and reports a failure without a suggestion", () => {
    const a = rig(undefined);
    a.runtime.startCalibration({ bpm: 40 });
    a.world.seconds(10);
    for (const c of clickStarts(a.sink)) a.runtime.tap(c + 0.6);
    const big = a.runtime.finishCalibration();
    expect(big.calibration.ok && big.calibration.offsetMs).toBeCloseTo(600, 6);
    expect(big.suggestedOffsetMs).toBe(300);

    const b = rig(undefined);
    b.runtime.startCalibration({ bpm: 120 });
    b.world.seconds(3);
    const none = b.runtime.finishCalibration();
    expect(none.calibration).toEqual({ ok: false, reason: "no-taps" });
    expect(none.suggestedOffsetMs).toBeUndefined();
  });

  it("finishing stops the click and the timer", () => {
    const { world, sink, runtime } = rig(undefined);
    runtime.startCalibration({ bpm: 120 });
    world.seconds(2);
    const at = world.now();
    runtime.finishCalibration();
    expect(runtime.getSnapshot().calibrating).toBe(false);
    expect(sink.calls.some((c) => c.kind === "cancelAfter" && c.time === at)).toBe(true);
    const calls = sink.calls.length;
    world.seconds(2);
    expect(sink.calls.length).toBe(calls);
    expect(world.pending().intervals).toBe(0);
  });

  it("starting it stops playback, and cancelling it stops the click", () => {
    const { world, sink, runtime } = rig("blues-12bar-bm");
    runtime.play();
    world.seconds(1);
    runtime.startCalibration({ bpm: 90 });
    expect(runtime.getSnapshot().playing).toBe(false);
    const guitarBefore = sink.handedOver().filter((h) => h.event.voice === "guitar").length;
    world.seconds(2);
    expect(sink.handedOver().filter((h) => h.event.voice === "guitar").length).toBe(guitarBefore);
    expect(sink.handedOver().some((h) => h.event.voice === "click")).toBe(true);
    runtime.cancelCalibration();
    expect(runtime.getSnapshot().calibrating).toBe(false);
    const n = sink.handedOver().length;
    world.seconds(2);
    expect(sink.handedOver().length).toBe(n);
  });
});

describe("flash cue", () => {
  it("is on for 50 ms of visual time at each calibration click and off otherwise", () => {
    expect(FLASH_SECONDS).toBe(0.05);
    const world = new FakeWorld();
    world.latency = 0.03;
    const sink = new RecordingSink(world.now);
    const runtime = createRuntime(world.deps(sink), undefined, { latencyOffsetMs: 20 });
    const seen: RuntimeSnapshot[] = [];
    runtime.subscribe(() => seen.push(runtime.getSnapshot()));
    runtime.startCalibration({ bpm: 120 });
    world.seconds(4);
    const clicks = clickStarts(sink);
    expect(clicks.length).toBeGreaterThan(5);
    let flashing = 0;
    for (const s of seen) {
      const expected = clicks.some((c) => s.visualTime >= c && s.visualTime < c + FLASH_SECONDS);
      expect(s.flash).toBe(expected);
      if (s.flash) flashing++;
    }
    // About 3 frames of 16.7 ms per flash.
    expect(flashing).toBeGreaterThanOrEqual(clicks.length * 2 - 4);
    expect(flashing).toBeLessThanOrEqual(clicks.length * 4);
    runtime.cancelCalibration();
    world.seconds(1);
    expect(runtime.getSnapshot().flash).toBe(false);
  });

  it("is never on outside calibration", () => {
    const { world, runtime } = rig("blues-12bar-bm", { clicks: true });
    const seen: RuntimeSnapshot[] = [];
    runtime.subscribe(() => seen.push(runtime.getSnapshot()));
    runtime.play();
    world.seconds(3);
    expect(seen.length).toBeGreaterThan(100);
    expect(seen.some((s) => s.flash)).toBe(false);
  });
});
