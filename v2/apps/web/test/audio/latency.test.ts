import { describe, expect, it } from "vitest";
import {
  LATENCY_OFFSET_MAX_MS,
  LATENCY_OFFSET_MIN_MS,
  calibrateTaps,
  clampLatencyOffsetMs,
  deviceOutputLatency,
  userOffsetFromCalibration,
  visualAudioTime,
} from "../../src/audio/latency";

describe("latency offset setting", () => {
  it("is -300 to +300 ms (02 section 5.4)", () => {
    expect(LATENCY_OFFSET_MIN_MS).toBe(-300);
    expect(LATENCY_OFFSET_MAX_MS).toBe(300);
  });

  it("clamps to -300..300 and keeps values inside", () => {
    expect(clampLatencyOffsetMs(0)).toBe(0);
    expect(clampLatencyOffsetMs(120.5)).toBe(120.5);
    expect(clampLatencyOffsetMs(-299)).toBe(-299);
    expect(clampLatencyOffsetMs(300)).toBe(300);
    expect(clampLatencyOffsetMs(301)).toBe(300);
    expect(clampLatencyOffsetMs(-1000)).toBe(-300);
    expect(clampLatencyOffsetMs(Infinity)).toBe(300);
    expect(clampLatencyOffsetMs(-Infinity)).toBe(-300);
  });

  it("treats NaN as no offset", () => {
    expect(clampLatencyOffsetMs(Number.NaN)).toBe(0);
  });
});

describe("deviceOutputLatency", () => {
  it("is baseLatency + outputLatency in seconds", () => {
    expect(deviceOutputLatency({ baseLatency: 0.01, outputLatency: 0.04 })).toBeCloseTo(0.05, 12);
  });

  it("treats a missing or non-finite field as 0", () => {
    expect(deviceOutputLatency({})).toBe(0);
    expect(deviceOutputLatency({ baseLatency: 0.005 })).toBeCloseTo(0.005, 12);
    expect(deviceOutputLatency({ outputLatency: 0.02 })).toBeCloseTo(0.02, 12);
    expect(deviceOutputLatency({ baseLatency: Number.NaN, outputLatency: 0.02 })).toBeCloseTo(0.02, 12);
    expect(deviceOutputLatency({ baseLatency: -1, outputLatency: 0.02 })).toBeCloseTo(0.02, 12);
  });
});

describe("visualAudioTime", () => {
  it("is the context time minus the output latency minus the user offset", () => {
    expect(visualAudioTime(10, 0, 0)).toBe(10);
    expect(visualAudioTime(10, 0.05, 0)).toBeCloseTo(9.95, 12);
    expect(visualAudioTime(10, 0.05, 100)).toBeCloseTo(9.85, 12);
    expect(visualAudioTime(10, 0.05, -100)).toBeCloseTo(10.05, 12);
  });

  it("clamps the user offset to the setting's range", () => {
    expect(visualAudioTime(10, 0, 1000)).toBeCloseTo(9.7, 12);
    expect(visualAudioTime(10, 0, -1000)).toBeCloseTo(10.3, 12);
  });
});

describe("calibrateTaps", () => {
  const beat = 0.5;
  const clicks = Array.from({ length: 16 }, (_, i) => 1 + i * beat);
  /** Deterministic jitter in [-j, j]. */
  const jitter = (i: number, j: number): number => j * Math.sin(i * 12.9898 + 4.1414);

  it.each([0, 0.035, 0.08, 0.2, -0.04])("recovers a known offset of %s s from jittered taps", (offset) => {
    const taps = clicks.map((c, i) => c + offset + jitter(i, 0.012));
    const r = calibrateTaps(clicks, taps, beat);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Math.abs(r.offsetMs - offset * 1000)).toBeLessThan(8);
    expect(r.used).toBe(clicks.length);
    expect(r.rejected).toBe(0);
    expect(r.spreadMs).toBeGreaterThan(0);
    expect(r.spreadMs).toBeLessThan(15);
  });

  it("gives an exact median and zero spread for perfectly regular taps", () => {
    const r = calibrateTaps(clicks, clicks.map((c) => c + 0.06), beat);
    expect(r).toEqual({ ok: true, offsetMs: expect.closeTo(60, 9), spreadMs: expect.closeTo(0, 9), used: 16, rejected: 0 });
  });

  it("rejects taps more than half a beat from every click", () => {
    const taps = [...clicks.map((c) => c + 0.05), 0, 0.2, clicks[15]! + 0.3, 30];
    const r = calibrateTaps(clicks, taps, beat);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rejected).toBe(4);
    expect(r.used).toBe(16);
    expect(r.offsetMs).toBeCloseTo(50, 6);
  });

  it("is robust to a few wild taps inside the click range (median, not mean)", () => {
    const taps = clicks.map((c, i) => c + (i % 5 === 0 ? -0.2 : 0.07));
    const r = calibrateTaps(clicks, taps, beat);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.offsetMs).toBeCloseTo(70, 6);
  });

  it("matches each tap to its nearest click, whatever the order", () => {
    const taps = clicks.map((c) => c + 0.04).reverse();
    const r = calibrateTaps([...clicks].reverse(), taps, beat);
    expect(r.ok && r.offsetMs).toBeCloseTo(40, 6);
  });

  it("derives the beat from the clicks when it is not given", () => {
    const taps = [...clicks.map((c) => c + 0.03), clicks[0]! - 0.3];
    const r = calibrateTaps(clicks, taps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.offsetMs).toBeCloseTo(30, 6);
    expect(r.rejected).toBe(1);
  });

  it("handles empty input with a typed failure", () => {
    expect(calibrateTaps([], [], beat)).toEqual({ ok: false, reason: "no-clicks" });
    expect(calibrateTaps([], [1, 2], beat)).toEqual({ ok: false, reason: "no-clicks" });
    expect(calibrateTaps(clicks, [], beat)).toEqual({ ok: false, reason: "no-taps" });
    expect(calibrateTaps(clicks, [100, 200], beat)).toEqual({ ok: false, reason: "no-matching-taps" });
  });

  it("ignores non-finite times", () => {
    const r = calibrateTaps([...clicks, Number.NaN], [...clicks.map((c) => c + 0.02), Number.NaN, Infinity], beat);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.offsetMs).toBeCloseTo(20, 6);
    expect(r.used).toBe(16);
  });

  it("turns a calibration into the user offset by removing the device latency, clamped", () => {
    expect(userOffsetFromCalibration(80, 0.03)).toBeCloseTo(50, 9);
    expect(userOffsetFromCalibration(10, 0.03)).toBeCloseTo(-20, 9);
    expect(userOffsetFromCalibration(900, 0)).toBe(300);
    expect(userOffsetFromCalibration(-900, 0)).toBe(-300);
  });
});
