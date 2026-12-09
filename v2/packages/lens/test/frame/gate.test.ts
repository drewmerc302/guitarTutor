import { describe, expect, test } from "vitest";
import type { FretboardFrame, LensTrack, PitchCurve } from "@gt/contracts";
import { frameAt } from "../../src/frame/index.js";
import { at, BAR, box1Lens, oneSegment, resolveTrack, synth } from "./helpers.js";

const OFF = { lookahead: "off" } as const;
const curve = (...pts: [number, number][]): PitchCurve => ({ points: pts.map(([tick, semitones]) => ({ tick, semitones })) });

function numbers(x: unknown, out: number[] = []): number[] {
  if (typeof x === "number") out.push(x);
  else if (Array.isArray(x)) for (const v of x) numbers(v, out);
  else if (typeof x === "object" && x !== null) for (const v of Object.values(x)) numbers(v, out);
  return out;
}

describe("WP-24 gate fixes", () => {
  test("a non-finite tick is treated as tick 0 and no number in the frame is NaN or infinite", () => {
    const tl = synth([{ tick: 0, duration: 960, string: 3, fret: 9, vibrato: { startTick: 0, depth: "slight" } }]);
    const { track, resolved } = oneSegment(tl);
    const zero = frameAt(tl, track, resolved, 0, { lookahead: "bar" });
    for (const t of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const f = frameAt(tl, track, resolved, t, { lookahead: "bar" });
      expect(f).toEqual(zero);
      expect(numbers(f).every(Number.isFinite)).toBe(true);
    }
  });

  test("half-semitone bends round symmetrically: ghost fret and sounding label mirror", () => {
    const tl = synth([
      { tick: 0, duration: 960, string: 3, fret: 9, pitch: curve([0, 0], [480, 0.5], [960, 0.5]) },
      { tick: 1920, duration: 960, string: 3, fret: 9, pitch: curve([0, 0], [480, -0.5], [960, -0.5]) },
    ]);
    const { track, resolved } = oneSegment(tl);
    const up = frameAt(tl, track, resolved, 600, OFF).active[0];
    const down = frameAt(tl, track, resolved, 1920 + 600, OFF).active[0];
    expect(up?.bend?.ghost.fret).toBe(10);
    expect(down?.bend?.ghost.fret).toBe(8);
    expect(up?.pitchOffset).toBe(0.5);
    expect(down?.pitchOffset).toBe(-0.5);
    const base = synth([
      { tick: 0, duration: 960, string: 3, fret: 10 },
      { tick: 1920, duration: 960, string: 3, fret: 8 },
    ]);
    const plain = oneSegment(base);
    expect(up?.bend?.ghost.label).toBe(frameAt(base, plain.track, plain.resolved, 100, OFF).active[0]?.labels.degree);
    expect(down?.bend?.ghost.label).toBe(frameAt(base, plain.track, plain.resolved, 1920 + 100, OFF).active[0]?.labels.degree);
    expect(up?.labels.sounding).toBe(frameAt(base, plain.track, plain.resolved, 100, OFF).active[0]?.labels.degree);
    expect(down?.labels.sounding).toBe(frameAt(base, plain.track, plain.resolved, 1920 + 100, OFF).active[0]?.labels.degree);
  });

  test("visiting never lists a cell that is in context or dimmed", () => {
    const lens1 = box1Lens();
    const lens2 = { ...box1Lens(), position: { system: "box", id: "box-3" } } as typeof lens1;
    const start = 2 * BAR;
    const track: LensTrack = [
      { startTick: 0, endTick: start, lens: lens1, title: "a", pinned: false },
      { startTick: start, endTick: 4 * BAR, lens: lens2, title: "b", pinned: false },
    ];
    const probe = synth([{ tick: 0, duration: 10, string: 3, fret: 9 }], { bars: 4 });
    const resolved = resolveTrack(probe.instrument, track);
    const ctx1 = new Set((resolved[1] ?? []).map(at));
    const dimmedOnly = (resolved[0] ?? []).filter((m) => !ctx1.has(at(m)))[0];
    expect(dimmedOnly).toBeDefined();
    const inBoth = (resolved[1] ?? [])[0];
    expect(inBoth).toBeDefined();
    const notes = [dimmedOnly, inBoth].flatMap((m, k) =>
      m === undefined ? [] : [{ tick: start + 100 + k * 500, duration: 200, string: m.string, fret: m.fret }],
    );
    const tl = synth(notes, { bars: 4 });
    const f: FretboardFrame = frameAt(tl, track, resolved, start + 300, OFF);
    expect(f.dimmed.map(at)).toContain(at(dimmedOnly as { string: number; fret: number }));
    const shown = new Set([...f.context, ...f.dimmed].map(at));
    expect(f.visiting.filter((v) => shown.has(at(v)))).toEqual([]);
  });

  test("derived fractions are quantised to 1e-6 and never -0", () => {
    const tl = synth(
      [
        {
          tick: 0,
          duration: 700,
          string: 3,
          fret: 9,
          vibrato: { startTick: 0, depth: "wide" },
          pitch: curve([0, 0], [333, 1], [700, 1]),
          slide: { kind: "legato", fromFret: 9, toFret: 12, startTick: 0, endTick: 700 },
        },
      ],
      { bpm: 137 },
    );
    const { track, resolved } = oneSegment(tl);
    for (let t = 0; t < 700; t += 37) {
      const f = frameAt(tl, track, resolved, t, OFF);
      const m = f.active[0];
      const vals = [f.seconds, m?.progress, m?.pitchOffset, m?.vibrato?.phase, m?.slide?.t];
      for (const v of vals) {
        expect(v).toBeDefined();
        expect(Math.round((v as number) * 1e6) / 1e6).toBe(v);
        expect(Object.is(v, -0)).toBe(false);
      }
      expect(m?.vibrato?.phase).toBeLessThan(1);
    }
    expect(Object.is(frameAt(tl, track, resolved, 0, OFF).active[0]?.pitchOffset, 0)).toBe(true);
  });
});
