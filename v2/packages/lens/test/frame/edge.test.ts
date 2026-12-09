import { describe, expect, test } from "vitest";
import type { ActiveMarker, FretboardFrame, Lens, PitchCurve, Timeline } from "@gt/contracts";
import { frameAt, viewportFor } from "../../src/frame/index.js";
import { at, B_MINOR, BAR, box1Lens, oneSegment, prepare, synth } from "./helpers.js";

const OFF = { lookahead: "off" } as const;

function frameOf(tl: Timeline, tick: number, lens?: Lens): FretboardFrame {
  const { track, resolved } = oneSegment(tl, lens);
  return frameAt(tl, track, resolved, tick, OFF);
}

function marker(f: FretboardFrame, eventId: string): ActiveMarker {
  const m = f.active.find((a) => a.eventId === eventId);
  if (m === undefined) throw new Error(`no active marker ${eventId}`);
  return m;
}

const curve = (...pts: [number, number][]): PitchCurve => ({ points: pts.map(([tick, semitones]) => ({ tick, semitones })) });
const E7 = { root: { letter: "E", accidental: 0 }, quality: "7" } as const;

describe("frameAt edge cases", () => {
  test("an empty lens track: segment -1, no context, labels from the timeline's key (C major without one)", () => {
    const tl = synth([{ tick: 0, duration: 960, string: 3, fret: 9 }]);
    const f = frameAt(tl, [], [], 100, { lookahead: "next" });
    expect(f.segment).toBe(-1);
    expect(f.title).toBe("");
    expect(f.context).toEqual([]);
    expect(f.visiting).toEqual([]);
    expect(f.active[0]?.labels).toEqual({ degree: "4", note: "E", sounding: "4" });
    const noKey: Timeline = { ...tl };
    delete noKey.key;
    expect(frameAt(noKey, [], [], 100, OFF).active[0]?.labels.degree).toBe("3");
  });

  test("a lens with a chord: visiting roles, chord degrees and chord-relative labels", () => {
    const tl = synth([
      { tick: 0, duration: 480, string: 3, fret: 11 },
      { tick: 480, duration: 480, string: 3, fret: 13 },
      { tick: 960, duration: 480, string: 2, fret: 12 },
      { tick: 1440, duration: 480, string: 3, fret: 6 },
      { tick: 1920, duration: 480, string: 2, fret: 15 },
      { tick: 2400, duration: 480, string: 3, fret: 9 },
    ]);
    const lens: Lens = { ...box1Lens(), chord: E7 };
    const f = frameOf(tl, 1200, lens);
    const roles = Object.fromEntries(f.visiting.map((v) => [at(v), [v.role, v.labels.degree, v.labels.chordDegree]]));
    expect(roles).toEqual({
      "3:11": ["scaleTone", "5", "2"],
      "3:13": ["outside", "6", "3"],
      "2:12": ["root", "1", "5"],
      "3:6": ["outside", "2", "6"],
      "2:15": ["chordTone", "b3", "b7"],
    });
    const byChord: Lens = { ...lens, degreesRelativeTo: "chord" };
    const g = frameOf(tl, 2500, byChord);
    expect(marker(g, "2400/3").labels.degree).toBe("1");
    // A chord-only lens: no scale, everything off the chord is outside.
    const chordOnly: Lens = { key: B_MINOR, chord: E7, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false };
    const h = frameOf(tl, 200, chordOnly);
    expect(h.visiting.find((v) => at(v) === "3:11")?.role).toBe("outside");
  });

  test("a tremolo or trill faster than 8 a second stays lit with trill: true", () => {
    // 120 bpm: 120 ticks = 62.5 ms between strikes.
    const fast = [0, 120, 240, 360].map((tick, i) => ({ tick, duration: 120, string: 3, fret: i % 2 === 0 ? 7 : 9 }));
    const tremolo = [1920, 2040, 2160, 2280].map((tick) => ({ tick, duration: 120, string: 2, fret: 7 }));
    const broken = [3840, 3960, 4080, 4200].map((tick, i) => ({ tick, duration: 120, string: 1, fret: [7, 9, 7, 10][i] as number }));
    const tl = synth([...fast, ...tremolo, ...broken, { tick: 4800, duration: 960, string: 2, fret: 7 }]);
    expect(marker(frameOf(tl, 130), "120/3").trill).toBe(true);
    // No retrigger gap inside a tremolo: still lit just before the next strike.
    expect(marker(frameOf(tl, 2039), "1920/2").trill).toBe(true);
    // 7 9 7 is a trill; the run breaks at 10 and the pair 7 10 alone is not one.
    expect(marker(frameOf(tl, 3970), "3960/1").trill).toBe(true);
    expect(marker(frameOf(tl, 4210), "4200/1").trill).toBeUndefined();
    expect(marker(frameOf(tl, 4900), "4800/2").trill).toBeUndefined();
  });

  test("before tick 0 (count-in) and after the end", () => {
    const p = prepare("blues-12bar-bm");
    const before = frameAt(p.timeline, p.track, p.resolved, -960, OFF);
    expect(before.bar).toEqual({ index: -1, beat: -1 });
    expect(before.active).toEqual([]);
    expect(before.segment).toBe(0);
    const after = frameAt(p.timeline, p.track, p.resolved, p.timeline.endTick + 100, OFF);
    expect(after.active).toEqual([]);
    expect(after.bar.index).toBe(11);
  });

  test("bar.chord comes from the chord span holding the tick", () => {
    const tl: Timeline = {
      ...synth([{ tick: 0, duration: 960, string: 3, fret: 9 }]),
      chords: [{ startTick: 0, endTick: BAR, chord: E7, source: "file" }],
    };
    expect(frameOf(tl, 100).bar).toEqual({ index: 0, beat: 1 + 100 / 960, chord: E7 });
  });

  test("a timeline without bars or tempo points still frames", () => {
    const base = synth([{ tick: 0, duration: 960, string: 3, fret: 9 }], { hands: [{ startTick: 0, endTick: 960, anchorFret: 7, span: 4 }] });
    const tl: Timeline = { ...base, bars: [], tempo: { points: [] } };
    const f = frameOf(tl, 480);
    expect(f.seconds).toBe(0.25);
    expect(f.bar).toEqual({ index: 0, beat: 1.5 });
    const v = viewportFor(tl, 0, "follow", { loFret: 0, hiFret: 3, sinceTick: 0 });
    expect(v).toEqual({ loFret: 0, hiFret: 3, sinceTick: 0 });
    expect(viewportFor(tl, 8 * 960, "follow", v)).toEqual({ loFret: 5, hiFret: 12, sinceTick: 8 * 960 });
  });

  test("curves: delayed bend, vertical step, late first point, empty curve, release dip", () => {
    const tl = synth([
      { tick: 0, duration: 1920, string: 3, fret: 9, pitch: curve([0, 0], [480, 0], [960, 2], [1920, 2]) },
      { tick: 1920, duration: 960, string: 3, fret: 7, pitch: curve([0, 0], [0, 2], [960, 2]) },
      { tick: 2880, duration: 960, string: 2, fret: 7, pitch: curve([100, 1], [960, 1]) },
      { tick: 3840, duration: 960, string: 2, fret: 10, pitch: curve() },
      { tick: 4800, duration: 960, string: 5, fret: 7, pitch: curve([0, 0], [480, -1], [960, -1]) },
    ]);
    const delayed = marker(frameOf(tl, 240), "0/3");
    expect([delayed.pitchOffset, delayed.bend?.phase]).toEqual([0, "pre"]);
    const step = marker(frameOf(tl, 1920), "1920/3");
    expect([step.pitchOffset, step.bend?.phase]).toEqual([2, "held"]);
    const late = marker(frameOf(tl, 2930), "2880/2");
    expect([late.pitchOffset, late.bend?.phase]).toEqual([1, "pre"]);
    const empty = marker(frameOf(tl, 3900), "3840/2");
    expect([empty.pitchOffset, empty.bend]).toEqual([0, undefined]);
    // A dip on string 5: the neighbour toward string 4 at fret 7 (in box 1) is covered.
    const dip = frameOf(tl, 5500);
    expect(marker(dip, "4800/5").bend).toMatchObject({ target: -1, amount: "other", ghost: { string: 5, fret: 6 } });
    expect(dip.suppressed.map(at)).toEqual(["4:7"]);
  });

  test("an open-string bend suppresses nothing; a zero-length slide jumps; a hammer with no origin has no link", () => {
    const tl = synth([
      { tick: 0, duration: 960, string: 3, fret: 0, pitch: curve([0, 0], [480, 2], [960, 2]) },
      { tick: 960, duration: 960, string: 2, fret: 7, slide: { fromFret: 7, toFret: 5, startTick: 480, endTick: 480, kind: "out" } },
      { tick: 1920, duration: 960, string: 4, fret: 7, via: "hammer" },
    ]);
    const open = frameOf(tl, 600);
    expect(marker(open, "0/3").bend?.ghost).toMatchObject({ fret: 2 });
    expect(open.suppressed).toEqual([]);
    expect(marker(frameOf(tl, 1000), "960/2").slide?.t).toBe(0);
    expect(marker(frameOf(tl, 1440), "960/2").slide?.t).toBe(1);
    expect(marker(frameOf(tl, 2000), "1920/4").linkFrom).toBeUndefined();
  });

  test("deflection cap: a neighbour within one fret, and siblings with different curves", () => {
    const tl = synth([
      { tick: 0, duration: 960, string: 3, fret: 9, pitch: curve([0, 0], [480, 2], [960, 2]) },
      { tick: 0, duration: 960, string: 4, fret: 10 },
      { tick: 0, duration: 960, string: 1, fret: 9 },
      { tick: 960, duration: 960, string: 2, fret: 10, pitch: curve([0, 0], [480, 2], [960, 2]) },
      { tick: 960, duration: 960, string: 1, fret: 10, pitch: curve([0, 0], [240, 1], [480, 1], [960, 1]) },
    ]);
    expect(marker(frameOf(tl, 600), "0/3").bend?.deflectionCap).toBe(0.5);
    const g = frameOf(tl, 1500);
    expect(marker(g, "960/2").bend?.deflectionCap).toBe(0.5);
    expect(marker(g, "960/1").bend?.deflectionCap).toBe(0.5);
  });
});

describe("viewportFor edge cases", () => {
  test("a seek back changes at once; a hand past the neck shows the whole neck", () => {
    const tl = synth([{ tick: 0, duration: 960, string: 3, fret: 7 }], {
      bars: 4,
      hands: [
        { startTick: 0, endTick: BAR, anchorFret: 7, span: 4 },
        { startTick: BAR, endTick: 2 * BAR, anchorFret: 30, span: 4 },
      ],
    });
    const later = { loFret: 10, hiFret: 17, sinceTick: 3 * BAR };
    expect(viewportFor(tl, 0, "follow", later)).toEqual({ loFret: 5, hiFret: 12, sinceTick: 0 });
    expect(viewportFor(tl, BAR, "follow", undefined)).toEqual({ loFret: 5, hiFret: 12, sinceTick: 0 });
    expect(viewportFor(tl, 3 * BAR, "follow", undefined)).toEqual({ loFret: 0, hiFret: 24, sinceTick: 2 * BAR });
    expect(viewportFor(tl, 0, "full", later)).toEqual({ loFret: 0, hiFret: 24, sinceTick: 0 });
  });
});
