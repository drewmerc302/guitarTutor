import { describe, expect, test } from "vitest";
import type { ActiveMarker, FrameOptions, FretboardFrame, PitchCurve } from "@gt/contracts";
import { frameAt, VIBRATO_RATE_HZ } from "../../src/frame/index.js";
import { at, BAR, oneSegment, prepare, synth, type Prepared } from "./helpers.js";

const NEXT: FrameOptions = { lookahead: "next" };
const OFF: FrameOptions = { lookahead: "off" };

function frame(p: Prepared, tick: number, opts: FrameOptions = NEXT): FretboardFrame {
  return frameAt(p.timeline, p.track, p.resolved, tick, opts);
}

function only(f: FretboardFrame, eventId: string): ActiveMarker {
  const m = f.active.find((a) => a.eventId === eventId);
  if (m === undefined) throw new Error(`no active marker ${eventId} at ${f.tick}`);
  return m;
}

const bendFull = prepare("bend-full");
const blues = prepare("blues-12bar-bm");

describe("frameAt bends", () => {
  test("FR-2 bend-full halfway through the linear rise: 1.0, rising, ghost 3/11 '5', sounding b5", () => {
    const f = frame(bendFull, 2400);
    const m = only(f, "1920/3");
    expect(m.string).toBe(3);
    expect(m.fret).toBe(9);
    expect(m.pitchOffset).toBeCloseTo(1.0, 9);
    expect(m.bend?.phase).toBe("rising");
    expect(m.bend?.target).toBe(2);
    expect(m.bend?.ghost).toEqual({ string: 3, fret: 11, label: "5" });
    expect(m.labels.degree).toBe("4");
    expect(m.labels.sounding).toBe("b5");
    expect(m.progress).toBeCloseTo(0.25, 9);
  });

  test("FR-3 the same event after the rise: 2.0, held, sounding 5", () => {
    const m = only(frame(bendFull, 3360), "1920/3");
    expect(m.pitchOffset).toBeCloseTo(2.0, 9);
    expect(m.bend?.phase).toBe("held");
    expect(m.labels.sounding).toBe("5");
    expect(m.bend?.amount).toBe("full");
  });

  test("FR-4 the context marker at string 4 fret 9 is suppressed during the bend, not before or after", () => {
    const marker = bendFull.resolved[0]?.find((c) => c.string === 4 && c.fret === 9);
    expect(marker).toBeDefined();
    const suppressedAt = (t: number) => frame(bendFull, t).suppressed.some((p) => at(p) === "4:9");
    for (const t of [1440, 1919, 3840, 4320]) expect(suppressedAt(t), `tick ${t}`).toBe(false);
    for (let t = 1920; t < 3840; t += 96) expect(suppressedAt(t), `tick ${t}`).toBe(true);
    expect(frame(bendFull, 2400).context).toContain(marker);
  });

  test("FR-15 a double-stop bend reports the same pitchOffset for both notes and suppresses neither", () => {
    const p = prepare("double-stop-bend");
    for (const t of [1440, 2400]) {
      const f = frame(p, t);
      const a = only(f, "960/1");
      const b = only(f, "960/2");
      expect(a.pitchOffset).toBe(b.pitchOffset);
      expect(a.bend?.phase).toBe(b.bend?.phase);
      const sup = f.suppressed.map(at);
      expect(sup).not.toContain("1:10");
      expect(sup).not.toContain("2:10");
    }
    expect(only(frame(p, 1440), "960/1").pitchOffset).toBeCloseTo(1.0, 9);
  });

  test("FR-16 a unison bend against a sounding note on the next string caps the deflection hint at 0.5 and keeps both markers", () => {
    const p = prepare("unison-bend");
    for (const t of [480, 1440]) {
      const f = frame(p, t);
      const bent = only(f, "0/3");
      const held = only(f, "0/2");
      expect(bent.bend?.deflectionCap).toBe(0.5);
      expect(held.bend).toBeUndefined();
      expect(f.suppressed.map(at)).not.toContain("2:7");
      expect(bent.bend?.ghost.label).toBe(held.labels.degree);
    }
    expect(frame(p, 2400).active.every((a) => a.bend?.deflectionCap === undefined)).toBe(true);
    // A lone bend with nothing on the neighbouring strings has no cap.
    expect(only(frame(bendFull, 2400), "1920/3").bend?.deflectionCap).toBeUndefined();
  });

  test("FR-17 bend amounts: 1.0 '1/2', 2.0 'full', 3.0 '1 1/2', 0.5 '1/4' (and 4.0 '2', 1.5 'other')", () => {
    const curve = (peak: number): PitchCurve => ({
      points: [
        { tick: 0, semitones: 0 },
        { tick: 480, semitones: peak },
        { tick: 960, semitones: peak },
      ],
    });
    const peaks = [1.0, 2.0, 3.0, 0.5, 4.0, 1.5];
    const tl = synth(peaks.map((peak, i) => ({ tick: i * 960, duration: 960, string: 3, fret: 7, pitch: curve(peak) })));
    const { track, resolved } = oneSegment(tl);
    const amounts = peaks.map((_, i) => frameAt(tl, track, resolved, i * 960 + 700, OFF).active[0]?.bend?.amount);
    expect(amounts).toEqual(["1/2", "full", "1 1/2", "1/4", "2", "other"]);
  });

  test("FR-18 a bend not back at 0 when the pull-off starts hands off cleanly: one marker on the string, at rest", () => {
    const p = prepare("bend-release-pull");
    const before = only(frame(p, 5759), "3840/2");
    expect(before.pitchOffset).toBeGreaterThan(0.9);
    const f = frame(p, 5760);
    const onString = f.active.filter((a) => a.string === 2);
    expect(onString).toHaveLength(1);
    const m = onString[0] as ActiveMarker;
    expect(m.eventId).toBe("5760/2");
    expect(m.via).toBe("pull");
    expect(m.pitchOffset).toBe(0);
    expect(m.bend).toBeUndefined();
    expect(m.labels.sounding).toBe(m.labels.degree);
    expect(m.linkFrom).toEqual({ string: 2, fret: 10 });
    // Bar 0: the curve is back at 0, a normal hand-off.
    const g = frame(p, 1920);
    expect(g.active.map((a) => a.eventId)).toEqual(["1920/2"]);
  });
});

describe("frameAt timing", () => {
  test("FR-5 between two notes with a gap, active is empty and context is unchanged", () => {
    const p = prepare("slide-out-down");
    const during = frame(p, 384);
    const gap = frame(p, 1440);
    expect(during.active).toHaveLength(1);
    expect(gap.active).toEqual([]);
    expect(gap.segment).toBe(during.segment);
    expect(gap.context).toBe(during.context);
  });

  test("FR-6 re-striking one note with a 10 ms gap leaves no active marker in the 50 ms before the second strike", () => {
    // 120 bpm: 1 ms = 1.92 ticks; a 19-tick gap is just under 10 ms; 50 ms = 96 ticks.
    const tl = synth([
      { tick: 0, duration: 941, string: 3, fret: 7 },
      { tick: 960, duration: 960, string: 3, fret: 7 },
    ]);
    const { track, resolved } = oneSegment(tl);
    const active = (t: number) => frameAt(tl, track, resolved, t, OFF).active.map((a) => a.eventId);
    expect(active(0)).toEqual(["0/3"]);
    expect(active(863)).toEqual(["0/3"]);
    for (let t = 864; t < 960; t += 4) expect(active(t), `tick ${t}`).toEqual([]);
    expect(active(959)).toEqual([]);
    expect(active(960)).toEqual(["960/3"]);
    // A different fret is not a re-strike: the earlier marker runs to its end.
    const moved = synth([
      { tick: 0, duration: 941, string: 3, fret: 7 },
      { tick: 960, duration: 960, string: 3, fret: 9 },
    ]);
    const m = oneSegment(moved);
    expect(frameAt(moved, m.track, m.resolved, 900, OFF).active.map((a) => a.eventId)).toEqual(["0/3"]);
  });

  test("FR-7 vibrato phase is 0 before startTick and cycles at the configured rate after it", () => {
    const p = prepare("vibrato");
    expect(VIBRATO_RATE_HZ.slight === 5.5 || VIBRATO_RATE_HZ.slight === 6.5).toBe(true);
    expect(VIBRATO_RATE_HZ.wide === 5.5 || VIBRATO_RATE_HZ.wide === 6.5).toBe(true);
    // 120 bpm: 1,920 ticks per second. Slight vibrato on 0/3 starts at tick 288.
    for (const t of [0, 144, 287]) expect(only(frame(p, t), "0/3").vibrato?.phase).toBe(0);
    expect(only(frame(p, 288), "0/3").vibrato?.phase).toBe(0);
    const cycle = 1920 / VIBRATO_RATE_HZ.slight;
    const phase = (t: number) => only(frame(p, t), "0/3").vibrato?.phase ?? -1;
    expect(phase(288 + cycle / 4)).toBeCloseTo(0.25, 6);
    expect(phase(288 + cycle / 2)).toBeCloseTo(0.5, 6);
    expect(phase(288 + cycle * 3 + cycle / 4)).toBeCloseTo(0.25, 6);
    expect(only(frame(p, 960), "0/3").vibrato?.depth).toBe(0.2);
    // Wide vibrato on 1920/1 starts 240 ticks in.
    const wideCycle = 1920 / VIBRATO_RATE_HZ.wide;
    expect(only(frame(p, 2000), "1920/1").vibrato?.phase).toBe(0);
    expect(only(frame(p, 2160 + wideCycle / 2), "1920/1").vibrato?.phase).toBeCloseTo(0.5, 6);
    expect(only(frame(p, 2400), "1920/1").vibrato?.depth).toBe(0.35);
  });

  test("FR-8 slide 7 to 9: slide.t goes 0 to 1 over the slide span and the marker stays at fret 7 until the destination starts", () => {
    const p = prepare("slide-legato");
    const slideAt = (t: number) => only(frame(p, t), "0/3");
    for (const t of [0, 180, 360]) expect(slideAt(t).slide).toEqual({ fromFret: 7, toFret: 9, t: 0 });
    expect(slideAt(420).slide?.t).toBeCloseTo(0.5, 9);
    expect(slideAt(450).slide?.t).toBeCloseTo(0.75, 9);
    for (const t of [0, 360, 420, 479]) expect(slideAt(t).fret).toBe(7);
    expect(slideAt(479).slide?.t).toBeGreaterThan(0.99);
    const dest = only(frame(p, 480), "480/3");
    expect(dest.fret).toBe(9);
    expect(dest.via).toBe("slide");
    expect(dest.linkFrom).toEqual({ string: 3, fret: 7 });
    expect(frame(p, 480).active).toHaveLength(1);
    // The path (fret 9 on string 3) is suppressed while the slide's origin sounds, when a marker lies there.
    const tl = synth([
      { tick: 0, duration: 480, string: 3, fret: 7, slide: { fromFret: 7, toFret: 9, startTick: 360, endTick: 480, kind: "legato" } },
      { tick: 480, duration: 480, string: 3, fret: 9, via: "slide" },
    ]);
    const { track, resolved } = oneSegment(tl);
    expect(frameAt(tl, track, resolved, 420, OFF).suppressed.map(at)).toEqual(["3:9"]);
    expect(frameAt(tl, track, resolved, 600, OFF).suppressed).toEqual([]);
  });
});

describe("frameAt context and lookahead", () => {
  test("FR-10 context array identity is stable across ticks within one segment", () => {
    const a = frame(blues, 0);
    const ticks = [1, 480, 1440, 7000, 10020, 15359];
    for (const t of ticks) {
      const f = frame(blues, t);
      expect(f.segment).toBe(0);
      expect(f.context).toBe(a.context);
    }
    expect(a.context).toBe(blues.resolved[0]);
    const b = frame(blues, 15840);
    expect(b.segment).toBe(1);
    expect(b.context).toBe(blues.resolved[1]);
    expect(frame(blues, 29000).context).toBe(b.context);
    expect(b.context.every((c) => c.tier === "current")).toBe(true);
  });

  test("dimmed: the previous segment's markers for one bar after a change, then empty", () => {
    const f = frame(blues, 15840);
    expect(f.dimmed).toHaveLength(blues.resolved[0]?.length ?? -1);
    expect(f.dimmed.every((c) => c.tier === "dimmed")).toBe(true);
    expect(frame(blues, 15360 + 3839).dimmed).toBe(f.dimmed);
    expect(frame(blues, 15360 + 3840).dimmed).toEqual([]);
    expect(frame(blues, 15000).dimmed).toEqual([]);
  });

  test("FR-13 lookahead next holds exactly the next group; off leaves it empty; bar holds the remaining groups of the bar", () => {
    // Bar 0 of the blues: groups at 0, 1920, 2400, 2880; bar 1 starts at 3840.
    const next = frame(blues, 2000, { lookahead: "next" });
    expect(next.upcoming.map((u) => [u.eventId, u.next, u.leadTicks])).toEqual([["2400/2", true, 400]]);
    expect(next.upcoming[0]?.labels).toEqual({ degree: "b7", note: "A" });
    expect(frame(blues, 2000, { lookahead: "off" }).upcoming).toEqual([]);
    const bar = frame(blues, 2000, { lookahead: "bar" });
    expect(bar.upcoming.map((u) => [u.eventId, u.next])).toEqual([
      ["2400/2", true],
      ["2880/1", false],
    ]);
    // Every note of a chord group is upcoming.
    const strum = prepare("strum-chord");
    const s = frameAt(strum.timeline, strum.track, strum.resolved, 480, { lookahead: "next" });
    expect(s.upcoming.map((u) => u.eventId).sort()).toEqual(["1920/1", "1920/2", "1920/3", "1920/4", "1920/5", "1920/6"]);
  });

  test("FR-14 with a loop set, the frame for the last group before B lists the first group at A as upcoming", () => {
    const loop = { a: 0, b: 3840 };
    const f = frame(blues, 3000, { lookahead: "next", loop });
    expect(f.upcoming.map((u) => [u.eventId, u.next, u.leadTicks])).toEqual([["0/3", true, 840]]);
    expect(frame(blues, 3000, { lookahead: "next" }).upcoming.map((u) => u.eventId)).toEqual(["3840/1"]);
    // Outside the loop, the loop does not matter.
    expect(frame(blues, 5000, { lookahead: "next", loop }).upcoming.map((u) => u.eventId)).toEqual(["5760/2"]);
  });

  test("visiting: notes outside the segment's pattern within one bar either side of the tick", () => {
    // Fret 11 on string 3 (F#, the 5) is outside box 1 of B minor pentatonic.
    const tl = synth(
      [
        { tick: 0, duration: 960, string: 3, fret: 7 },
        { tick: 4 * BAR, duration: 960, string: 3, fret: 11 },
      ],
      { bars: 8 },
    );
    const { track, resolved } = oneSegment(tl);
    const visiting = (t: number) => frameAt(tl, track, resolved, t, OFF).visiting.map(at);
    expect(visiting(0)).toEqual([]);
    expect(visiting(3 * BAR - 1)).toEqual([]);
    expect(visiting(3 * BAR)).toEqual(["3:11"]);
    expect(visiting(4 * BAR + 960 + BAR)).toEqual(["3:11"]);
    expect(visiting(4 * BAR + 960 + BAR + 1)).toEqual([]);
    const v = frameAt(tl, track, resolved, 4 * BAR, OFF).visiting[0];
    expect(v?.labels).toEqual({ degree: "5", note: "F#" });
    expect(v?.role).toBe("scaleTone");
  });
});
