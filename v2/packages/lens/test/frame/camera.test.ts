import { describe, expect, test } from "vitest";
import type { HandPosition, PitchCurve, Timeline, Viewport } from "@gt/contracts";
import { frameAt, viewportFor } from "../../src/frame/index.js";
import { BAR, oneSegment, prepare, synth } from "./helpers.js";

const hand = (startTick: number, endTick: number, anchorFret: number): HandPosition => ({
  startTick,
  endTick,
  anchorFret,
  span: 4,
});

const held: PitchCurve = {
  points: [
    { tick: 0, semitones: 0 },
    { tick: 480, semitones: 2 },
    { tick: 3 * BAR, semitones: 2 },
  ],
};

/**
 * A hand that moves every bar between frets 5 and 12, with a bend sustained
 * from bar 3 to bar 6 across two hand changes.
 */
function restless(): Timeline {
  const hands = Array.from({ length: 12 }, (_, i) => hand(i * BAR, (i + 1) * BAR, i % 2 === 0 ? 5 : 12));
  return synth(
    [
      { tick: 0, duration: BAR, string: 3, fret: 5 },
      { tick: BAR, duration: BAR, string: 3, fret: 12 },
      { tick: 2 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 3 * BAR, duration: 3 * BAR, string: 3, fret: 14, pitch: held },
      { tick: 6 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 7 * BAR, duration: BAR, string: 3, fret: 12 },
      { tick: 8 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 9 * BAR, duration: BAR, string: 3, fret: 12 },
    ],
    { bars: 12, hands },
  );
}

function walk(tl: Timeline, step: number): Viewport[] {
  const out: Viewport[] = [];
  let prev: Viewport | undefined;
  for (let t = 0; t < tl.endTick; t += step) {
    prev = viewportFor(tl, t, "follow", prev);
    out.push(prev);
  }
  return out;
}

describe("viewportFor", () => {
  test("FR-11 follow does not change during a sustained bend and changes at most once per two bars", () => {
    const tl = restless();
    const step = 60;
    const seen = walk(tl, step);
    const changes: number[] = [];
    seen.forEach((v, i) => {
      const before = seen[i - 1];
      if (before !== undefined && (before.loFret !== v.loFret || before.hiFret !== v.hiFret)) changes.push(i * step);
    });
    expect(changes.length).toBeGreaterThan(1);
    for (let i = 1; i < changes.length; i++) {
      expect((changes[i] as number) - (changes[i - 1] as number)).toBeGreaterThanOrEqual(2 * BAR);
    }
    // The bend sounds from 3 * BAR to 6 * BAR: no change strictly inside it.
    for (const c of changes) expect(c > 3 * BAR && c < 6 * BAR, `change at ${c}`).toBe(false);
    // The window always lies on the neck.
    for (const v of seen) {
      expect(v.loFret).toBeGreaterThanOrEqual(0);
      expect(v.hiFret).toBeLessThanOrEqual(24);
      expect(v.loFret).toBeLessThan(v.hiFret);
    }
  });

  test("follow frames the hand position with a margin and tracks it on the blues", () => {
    const p = prepare("blues-12bar-bm");
    const at0 = viewportFor(p.timeline, 0, "follow", undefined);
    expect(at0.loFret).toBeLessThanOrEqual(6);
    expect(at0.hiFret).toBeGreaterThanOrEqual(11);
    const box3 = viewportFor(p.timeline, 15360, "follow", at0);
    expect(box3.loFret).toBeLessThanOrEqual(11);
    expect(box3.hiFret).toBeGreaterThanOrEqual(16);
    expect(box3.sinceTick).toBe(15360);
    // Unchanged window: the same viewport comes back.
    expect(viewportFor(p.timeline, 15400, "follow", box3)).toBe(box3);
    // The frame's camera agrees with the policy's window.
    const f = frameAt(p.timeline, p.track, p.resolved, 15840, { lookahead: "off" });
    expect(f.camera).toEqual({ loFret: box3.loFret, hiFret: box3.hiFret });
  });

  test("full shows the whole neck and never scrolls", () => {
    const tl = restless();
    const first = viewportFor(tl, 0, "full", undefined);
    expect([first.loFret, first.hiFret]).toEqual([0, 24]);
    let prev = first;
    for (let t = 0; t < tl.endTick; t += 480) {
      const v = viewportFor(tl, t, "full", prev);
      expect(v).toBe(first);
      prev = v;
    }
  });

  test("a timeline without hand positions shows the whole neck", () => {
    const tl = synth([{ tick: 0, duration: 960, string: 3, fret: 7 }]);
    const { track, resolved } = oneSegment(tl);
    expect(frameAt(tl, track, resolved, 0, { lookahead: "off" }).camera).toEqual({ loFret: 0, hiFret: 24 });
  });
});
