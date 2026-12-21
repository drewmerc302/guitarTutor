import fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { HandPosition, PitchCurve, Timeline, Viewport } from "@gt/contracts";
import { listFixtures } from "@gt/testkit";
import { frameAt, viewportFor } from "../../src/frame/index.js";
import { BAR, oneSegment, prepare, synth, type NoteSpec } from "./helpers.js";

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
 * A hand that moves every bar between frets 5 and 16, with a bend sustained
 * from bar 3 to bar 6 across two hand changes.
 */
function restless(): Timeline {
  const hands = Array.from({ length: 12 }, (_, i) => hand(i * BAR, (i + 1) * BAR, i % 2 === 0 ? 5 : 14));
  return synth(
    [
      { tick: 0, duration: BAR, string: 3, fret: 5 },
      { tick: BAR, duration: BAR, string: 3, fret: 16 },
      { tick: 2 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 3 * BAR, duration: 3 * BAR, string: 3, fret: 16, pitch: held },
      { tick: 6 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 7 * BAR, duration: BAR, string: 3, fret: 16 },
      { tick: 8 * BAR, duration: BAR, string: 3, fret: 5 },
      { tick: 9 * BAR, duration: BAR, string: 3, fret: 16 },
    ],
    { bars: 12, hands },
  );
}

const inView = (v: Viewport, fret: number): boolean => v.loFret <= fret && fret <= v.hiFret;
const width = (v: Viewport): number => v.hiFret - v.loFret + 1;

/** The ticks where the follow camera's window changes, from a walk in 60-tick steps (every note here starts on one). */
function moves(tl: Timeline): number[] {
  const out: number[] = [];
  let prev: Viewport | undefined;
  for (let t = 0; t < tl.endTick; t += 60) {
    const v = viewportFor(tl, t, "follow", prev);
    if (prev !== undefined && (prev.loFret !== v.loFret || prev.hiFret !== v.hiFret)) out.push(t);
    prev = v;
  }
  return out;
}

describe("viewportFor", () => {
  test("FR-11 every fretted note of every fixture is in view when it starts", () => {
    for (const name of listFixtures()) {
      const { timeline } = prepare(name);
      for (const e of timeline.events) {
        if (e.fret === 0) continue;
        expect(inView(viewportFor(timeline, e.tick, "follow"), e.fret), `${name} ${e.id}`).toBe(true);
      }
    }
  });

  test("FR-11 the view goes where the notes go, but never moves inside a sustained bend", () => {
    const changes = moves(restless());
    for (const c of changes) expect(c > 3 * BAR && c < 6 * BAR, `change at ${c}`).toBe(false);
    expect(changes).toEqual([1, 2, 3, 6, 7, 8, 9].map((bar) => bar * BAR));
  });

  test("notes that start during a sustained bend share its window, which widens to hold them", () => {
    const tl = synth([
      { tick: 0, duration: 2 * BAR, string: 3, fret: 5, pitch: held },
      { tick: BAR, duration: 960, string: 1, fret: 16 },
    ]);
    const during = viewportFor(tl, BAR, "follow");
    expect(inView(during, 5) && inView(during, 16)).toBe(true);
    expect(moves(tl)).toEqual([]);
  });

  test("the window keeps one width (10 frets) and widens only for a chord that needs more", () => {
    const tl = synth(
      [
        { tick: 0, duration: 960, string: 3, fret: 5 },
        { tick: BAR, duration: 960, string: 6, fret: 3 },
        { tick: BAR, duration: 960, string: 1, fret: 14 },
        { tick: 2 * BAR, duration: 960, string: 3, fret: 20 },
      ],
      { hands: [hand(0, 3 * BAR, 5)] },
    );
    expect([0, BAR, 2 * BAR].map((t) => width(viewportFor(tl, t, "follow")))).toEqual([10, 12, 10]);
  });

  test("a piece whose notes fit one window never moves, however the hand shifts", () => {
    const hands = Array.from({ length: 8 }, (_, i) => hand(i * BAR, (i + 1) * BAR, i % 2 === 0 ? 5 : 8));
    const notes = Array.from({ length: 8 }, (_, i) => ({ tick: i * BAR, duration: BAR, string: 3, fret: i % 2 === 0 ? 5 : 14 }));
    expect(moves(synth(notes, { hands }))).toEqual([]);
  });

  test("the view moves in the rest before the notes that need it, at most one beat early", () => {
    const long = synth([
      { tick: 0, duration: 960, string: 3, fret: 3 },
      { tick: 2 * BAR, duration: 960, string: 3, fret: 15 },
    ]);
    expect(moves(long)).toEqual([2 * BAR - 960]);
    const short = synth([
      { tick: 0, duration: 2 * BAR - 240, string: 3, fret: 3 },
      { tick: 2 * BAR, duration: 960, string: 3, fret: 15 },
    ]);
    expect(moves(short)).toEqual([2 * BAR - 240]);
  });

  test("a move comes forward to the first note of the same bar that already fits the new window", () => {
    const tl = synth([
      { tick: 0, duration: BAR, string: 3, fret: 5 },
      { tick: BAR, duration: 960, string: 3, fret: 12 },
      { tick: BAR + 960, duration: 960, string: 3, fret: 14 },
      { tick: BAR + 1920, duration: 960, string: 3, fret: 17 },
    ]);
    expect(moves(tl)).toEqual([BAR]);
  });

  test("a bend's target is in view with its note", () => {
    const tl = synth([{ tick: 0, duration: 960, string: 3, fret: 12, pitch: held }], { hands: [hand(0, BAR, 5)] });
    expect(viewportFor(tl, 0, "follow")).toMatchObject({ loFret: 5, hiFret: 14 });
  });

  test("the window sits where the hand is, and shows the nut when open strings are played and it can", () => {
    const boxed = synth([{ tick: 0, duration: 960, string: 3, fret: 9 }], { hands: [hand(0, BAR, 7)] });
    expect(viewportFor(boxed, 0, "follow")).toMatchObject({ loFret: 4, hiFret: 13 });
    const open = synth(
      [
        { tick: 0, duration: 960, string: 3, fret: 4 },
        { tick: 960, duration: 960, string: 1, fret: 0 },
      ],
      { hands: [hand(0, BAR, 4)] },
    );
    expect(viewportFor(open, 0, "follow")).toMatchObject({ loFret: 0, hiFret: 9 });
  });

  test("playing, seeking and looping land on the same window at the same tick", () => {
    const tl = restless();
    let prev: Viewport | undefined;
    for (const t of [0, 500, 8 * BAR, 100, 4 * BAR, 7 * BAR, 7 * BAR + 5, 0]) {
      prev = viewportFor(tl, t, "follow", prev);
      expect(prev).toEqual(viewportFor(tl, t, "follow"));
      expect(frameAt(tl, [], [], t, { lookahead: "off" }).camera).toEqual({ loFret: prev.loFret, hiFret: prev.hiFret });
    }
  });

  test("property: every fretted note starts in view, nothing moves inside a bend, windows stay on the neck", () => {
    const spec = fc.record({
      gap: fc.integer({ min: 0, max: 3 }),
      len: fc.integer({ min: 1, max: 12 }),
      string: fc.integer({ min: 1, max: 6 }),
      fret: fc.integer({ min: 0, max: 24 }),
      bent: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(spec, { minLength: 1, maxLength: 40 }), fc.integer({ min: 1, max: 20 }), (specs, anchor) => {
        const free = new Map<number, number>();
        const notes: NoteSpec[] = [];
        let at = 0;
        for (const s of specs) {
          at += s.gap * 480;
          const tick = Math.max(at, free.get(s.string) ?? 0);
          free.set(s.string, tick + s.len * 480);
          notes.push({ tick, duration: s.len * 480, string: s.string, fret: s.fret, ...(s.bent && s.fret > 0 ? { pitch: held } : {}) });
        }
        const tl = synth(notes, { hands: [hand(0, BAR, anchor)] });
        for (const e of tl.events) {
          const v = viewportFor(tl, e.tick, "follow");
          if (e.fret > 0) expect(inView(v, e.fret)).toBe(true);
          expect(v.loFret).toBeGreaterThanOrEqual(0);
          expect(v.hiFret).toBeLessThanOrEqual(24);
          expect(v.loFret).toBeLessThan(v.hiFret);
          if (e.pitch !== undefined) expect(viewportFor(tl, e.tick + e.duration - 1, "follow")).toBe(v);
        }
      }),
      { numRuns: 1000, seed: 20261221 },
    );
  });

  test("follow frames the hand position and tracks it on the blues", () => {
    const p = prepare("blues-12bar-bm");
    const at0 = viewportFor(p.timeline, 0, "follow", undefined);
    expect(at0.loFret).toBeLessThanOrEqual(7);
    expect(at0.hiFret).toBeGreaterThanOrEqual(11);
    const box3 = viewportFor(p.timeline, 15360, "follow", at0);
    expect(box3.loFret).toBeLessThanOrEqual(11);
    expect(box3.hiFret).toBeGreaterThanOrEqual(16);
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

  test("without fretted notes the first hand position is framed; with neither, the whole neck shows", () => {
    const open: NoteSpec[] = [{ tick: 0, duration: 960, string: 3, fret: 0 }];
    expect(viewportFor(synth(open, { hands: [hand(0, BAR, 7)] }), 0, "follow")).toMatchObject({ loFret: 4, hiFret: 13 });
    const tl = synth(open);
    const { track, resolved } = oneSegment(tl);
    expect(frameAt(tl, track, resolved, 0, { lookahead: "off" }).camera).toEqual({ loFret: 0, hiFret: 24 });
  });

  test("without hand positions the notes alone place the window", () => {
    const v = viewportFor(synth([{ tick: 0, duration: 960, string: 3, fret: 7 }]), 0, "follow");
    expect(inView(v, 7)).toBe(true);
    expect(width(v)).toBe(10);
  });
});
