import type { CountInBars, Timeline, TransportAction, TransportState } from "@gt/contracts";
import { fcParams, listFixtures } from "@gt/testkit";
import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { buildScore, compileFixture, compileOk, note } from "../compile/helpers.js";
import {
  initialTransport,
  nextGroup,
  positionAt,
  prevGroup,
  transport,
} from "../../src/transport/index.js";
import { deepFreeze, quarterTimeline, tempoChangeTimeline } from "./helpers.js";

/** At 60 bpm one second is 960 ticks; bars start at 0, 3,840, 7,680, 11,520; the end is 15,360. */
const BAR = 3840;

/** Applies actions in order. */
function run(state: TransportState, ...actions: TransportAction[]): TransportState {
  return actions.reduce((s, a) => transport(s, a), state);
}

describe("transport: TR-1 and TR-2 metric clock", () => {
  test("TR-1 play at speed 1 for 2 s at 60 bpm advances 1,920 ticks", () => {
    const tl = quarterTimeline(60);
    const s = transport(initialTransport(tl), { type: "play", audioTime: 10 });
    expect(positionAt(s, 10).tick).toBe(0);
    expect(positionAt(s, 12).tick).toBe(1920);
    expect(positionAt(s, 12).bar).toBe(0);
  });

  test("TR-1 positions go through the tempo map across a tempo change", () => {
    const tl = tempoChangeTimeline();
    const s = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    // Bars 0 and 1 at 60 bpm take 8 s; afterwards one second is 1,920 ticks.
    expect(positionAt(s, 8).tick).toBe(2 * BAR);
    expect(positionAt(s, 9).tick).toBe(2 * BAR + 1920);
    expect(positionAt(s, 9).bar).toBe(2);
  });

  test("TR-1 playback stops at the end of the piece", () => {
    const tl = quarterTimeline(60);
    const s = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    expect(positionAt(s, 1000).tick).toBe(tl.endTick);
    const t = transport(s, { type: "tick", audioTime: 1000 });
    expect(t.playing).toBe(false);
    expect(t.tick).toBe(tl.endTick);
  });

  test("TR-2 speed 0.5 advances half as far", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl), { type: "setSpeed", speed: 0.5, audioTime: 0 }, { type: "play", audioTime: 10 });
    expect(positionAt(s, 12).tick).toBe(960);
  });

  test("TR-2 changing speed mid-play does not jump the position", () => {
    const tl = quarterTimeline(60);
    const playing = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    const before = positionAt(playing, 2).tick;
    const slowed = transport(playing, { type: "setSpeed", speed: 0.5, audioTime: 2 });
    expect(positionAt(slowed, 2).tick).toBe(before);
    expect(positionAt(slowed, 4).tick).toBe(before + 960);
    const fast = transport(slowed, { type: "setSpeed", speed: 1, audioTime: 4 });
    expect(positionAt(fast, 4).tick).toBe(before + 960);
    expect(positionAt(fast, 5).tick).toBe(before + 960 + 960);
  });

  test("TR-2 speed is clamped to 0.25..1", () => {
    const s = initialTransport(quarterTimeline());
    expect(transport(s, { type: "setSpeed", speed: 3, audioTime: 0 }).speed).toBe(1);
    expect(transport(s, { type: "setSpeed", speed: 0.01, audioTime: 0 }).speed).toBe(0.25);
    expect(transport(s, { type: "setSpeed", speed: 0.75, audioTime: 0 }).speed).toBe(0.75);
    expect(initialTransport(quarterTimeline(), { speed: 9 }).speed).toBe(1);
  });
});

describe("transport: TR-3 loop", () => {
  const loop = { a: BAR, b: 2 * BAR };

  test("TR-3 the position wraps to A at B, and again after another loop length", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl), { type: "setLoop", loop, audioTime: 0 }, { type: "play", audioTime: 0 });
    expect(positionAt(s, 3).tick).toBe(2880);
    expect(positionAt(s, 4).tick).toBe(BAR);
    expect(positionAt(s, 7.5).tick).toBe(7200);
    expect(positionAt(s, 8).tick).toBe(BAR); // reached B: wrapped
    expect(positionAt(s, 9).tick).toBe(BAR + 960);
    expect(positionAt(s, 12).tick).toBe(BAR); // one more loop length: wrapped again
    expect(positionAt(s, 12.5).tick).toBe(BAR + 480);
  });

  test("TR-3 no drift after a thousand wraps", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl), { type: "setLoop", loop, audioTime: 0 }, { type: "play", audioTime: 0 });
    expect(positionAt(s, 4 + 4 * 1000 + 1).tick).toBe(BAR + 960);
    expect(positionAt(s, 4 + 4 * 1000).tick).toBe(BAR);
  });

  test("TR-3 a loop wraps through a tempo change", () => {
    const tl = tempoChangeTimeline();
    // Bar 1 (60 bpm, 4 s) to bar 3 (bar 2 at 120 bpm, 2 s): 6 s long, starting at 4 s.
    const l = { a: BAR, b: 3 * BAR };
    const s = run(initialTransport(tl), { type: "setLoop", loop: l, audioTime: 0 }, { type: "play", audioTime: 0 });
    expect(positionAt(s, 9).tick).toBe(2 * BAR + 1920); // 1 s into bar 2 at 120 bpm
    expect(positionAt(s, 10).tick).toBe(BAR); // 10 s is the wrap (bar 3 would start at 10 s)
    expect(positionAt(s, 11).tick).toBe(BAR + 960);
  });

  test("TR-3 loop points snap to bar or group boundaries; an empty loop is dropped", () => {
    const s = initialTransport(quarterTimeline(60));
    const snapped = transport(s, { type: "setLoop", loop: { a: 1000, b: 7000 }, audioTime: 0 });
    expect(snapped.loop).toEqual({ a: 960, b: 7680 });
    expect(transport(s, { type: "setLoop", loop: { a: 3840, b: 3840 }, audioTime: 0 }).loop).toBeUndefined();
    expect(transport(snapped, { type: "setLoop", loop: null, audioTime: 0 }).loop).toBeUndefined();
  });

  test("TR-3 property: wrapping is exact for any loop, speed and time", () => {
    const tl = quarterTimeline(60);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 }),
        fc.integer({ min: 1, max: 3 }),
        fc.constantFrom(0.25, 0.5, 0.75, 1),
        fc.integer({ min: 0, max: 40000 }),
        (barA, len, speed, quarterSeconds) => {
          const a = barA * BAR;
          const b = Math.min(4, barA + len) * BAR;
          const t = quarterSeconds / 4;
          const s = run(
            initialTransport(tl),
            { type: "setSpeed", speed, audioTime: 0 },
            { type: "setLoop", loop: { a, b }, audioTime: 0 },
            { type: "play", audioTime: 0 },
          );
          const raw = 960 * t * speed;
          const expected = raw < b ? raw : a + ((raw - a) % (b - a));
          const got = positionAt(s, t).tick;
          expect(got).toBeCloseTo(expected, 6);
          if (raw >= a) {
            expect(got).toBeGreaterThanOrEqual(a);
            expect(got).toBeLessThan(b);
          }
        },
      ),
      fcParams,
    );
  });
});

describe("transport: TR-4 count-in", () => {
  test("TR-4 a one-bar count-in delays tick 0 by one bar and reports negative beats", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl, { countIn: 1 }), { type: "play", audioTime: 10 });
    const p0 = positionAt(s, 10);
    expect(p0).toMatchObject({ tick: -BAR, bar: -1, beat: -4, inCountIn: true });
    const p1 = positionAt(s, 12);
    expect(p1).toMatchObject({ tick: -1920, bar: -1, beat: -2, inCountIn: true });
    const p2 = positionAt(s, 14);
    expect(p2).toMatchObject({ tick: 0, bar: 0, beat: 1, inCountIn: false });
    expect(positionAt(s, 15)).toMatchObject({ tick: 960, bar: 0, beat: 2, inCountIn: false });
  });

  test("TR-4 a two-bar count-in runs from -8 beats", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl, { countIn: 2 }), { type: "play", audioTime: 0 });
    expect(positionAt(s, 0)).toMatchObject({ tick: -2 * BAR, bar: -2, beat: -8, inCountIn: true });
    expect(positionAt(s, 4)).toMatchObject({ bar: -1, beat: -4, inCountIn: true });
    expect(positionAt(s, 8).tick).toBe(0);
  });

  test("TR-4 the count-in bar lasts one bar at the current tempo and scales with speed", () => {
    const tl = quarterTimeline(120);
    const s = run(
      initialTransport(tl, { countIn: 1 }),
      { type: "setSpeed", speed: 0.5, audioTime: 0 },
      { type: "play", audioTime: 0 },
    );
    // One bar at 120 bpm is 2 s; at half speed it takes 4 s.
    expect(positionAt(s, 0).tick).toBe(-BAR);
    expect(positionAt(s, 4).tick).toBe(0);
  });

  test("TR-4 pausing during the count-in and playing again continues it; no count-in without a count", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl, { countIn: 1 }), { type: "play", audioTime: 0 }, { type: "pause", audioTime: 1 });
    expect(s.tick).toBe(-BAR + 960);
    const again = transport(s, { type: "play", audioTime: 50 });
    expect(positionAt(again, 50).tick).toBe(-BAR + 960);
    const none = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    expect(positionAt(none, 0)).toMatchObject({ tick: 0, inCountIn: false });
  });

  test("TR-4 count-in is clamped to 0..2", () => {
    const s = initialTransport(quarterTimeline());
    const bad = (n: number): CountInBars => n as CountInBars;
    expect(transport(s, { type: "setCountIn", countIn: bad(7), audioTime: 0 }).countIn).toBe(2);
    expect(transport(s, { type: "setCountIn", countIn: bad(-1), audioTime: 0 }).countIn).toBe(0);
    expect(initialTransport(quarterTimeline(), { countIn: bad(5) }).countIn).toBe(2);
  });
});

/** Two bars of the given meter at 60 bpm (one quarter per second), one note per bar. */
function meterTimeline(timeSig: [number, number]): Timeline {
  const score = buildScore([{ tick: 0, duration: 960, notes: [note(3, 0)] }], { bpm: 60, bars: 2, timeSig });
  const result = compileOk(score, score.tracks[0]?.id ?? "");
  return { ...result, confidence: { sequence: 1, timing: 1, articulation: 1 } };
}

describe("transport: beat ticks per bar", () => {
  test("6/8 counts dotted quarters: beat 2 at 1,440 within the bar", () => {
    const tl = meterTimeline([6, 8]);
    expect(initialTransport(tl).timing.beatTicks).toEqual([1440, 1440]);
    const s = run(initialTransport(tl), { type: "play", audioTime: 0 });
    expect(positionAt(s, 0)).toMatchObject({ tick: 0, bar: 0, beat: 1 });
    expect(positionAt(s, 1.5)).toMatchObject({ tick: 1440, bar: 0, beat: 2 });
    expect(positionAt(s, 3)).toMatchObject({ tick: 2880, bar: 1, beat: 1 });
  });

  test("a one-bar 6/8 count-in starts at beat -2", () => {
    const s = run(initialTransport(meterTimeline([6, 8]), { countIn: 1 }), { type: "play", audioTime: 0 });
    expect(positionAt(s, 0)).toMatchObject({ tick: -2880, bar: -1, beat: -2, inCountIn: true });
  });

  test("3/8 is simple: 480 ticks per beat", () => {
    const tl = meterTimeline([3, 8]);
    expect(initialTransport(tl).timing.beatTicks).toEqual([480, 480]);
    const s = run(initialTransport(tl), { type: "play", audioTime: 0 });
    expect(positionAt(s, 0.5)).toMatchObject({ tick: 480, beat: 2 });
  });
});

describe("transport: TR-5 step", () => {
  test("TR-5 step forward moves to the next group's tick, back to the previous; both clamp", () => {
    const tl = quarterTimeline(60);
    const ticks = tl.groups.map((g) => g.tick);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    for (const mode of ["step", "metric"] as const) {
      let s = initialTransport(tl, { mode });
      expect(s.tick).toBe(0);
      const seen: number[] = [s.tick];
      for (let i = 1; i < ticks.length; i++) {
        s = transport(s, { type: "step", direction: "forward", audioTime: 0 });
        seen.push(s.tick);
        expect(s.group).toBe(i);
      }
      expect(seen).toEqual(ticks);
      // clamp at the end
      const end = transport(s, { type: "step", direction: "forward", audioTime: 0 });
      expect(end.tick).toBe(ticks[ticks.length - 1]);
      expect(end.group).toBe(ticks.length - 1);
      // walk back
      for (let i = ticks.length - 2; i >= 0; i--) {
        s = transport(s, { type: "step", direction: "back", audioTime: 0 });
        expect(s.tick).toBe(ticks[i]);
        expect(s.group).toBe(i);
      }
      const start = transport(s, { type: "step", direction: "back", audioTime: 0 });
      expect(start.tick).toBe(ticks[0]);
      expect(start.group).toBe(0);
    }
  });

  test("TR-5 low timing confidence starts in step mode; step mode never advances by the clock", () => {
    const tl = quarterTimeline(60, 0.3);
    const s = initialTransport(tl);
    expect(s.mode).toBe("step");
    expect(initialTransport(quarterTimeline(60, 0.5)).mode).toBe("metric");
    const played = transport(s, { type: "play", audioTime: 0 });
    expect(positionAt(played, 100).tick).toBe(0);
    const stepped = transport(played, { type: "step", direction: "forward", audioTime: 5 });
    expect(stepped.tick).toBe(tl.groups[1]?.tick);
    // J29: the arrived group's motion plays out, then holds just before the next group
    expect(positionAt(stepped, 5).tick).toBe(tl.groups[1]?.tick);
    expect(positionAt(stepped, 100).tick).toBe((tl.groups[2]?.tick as number) - 1);
  });

  test("TR-5 stepping while playing in metric mode re-anchors and keeps playing", () => {
    const tl = quarterTimeline(60);
    const s = run(initialTransport(tl), { type: "play", audioTime: 0 }, { type: "step", direction: "forward", audioTime: 0.5 });
    expect(s.playing).toBe(true);
    expect(s.anchor).toEqual({ audioTime: 0.5, tick: 960 });
    expect(positionAt(s, 1.5).tick).toBe(1920);
  });

  test("TR-5 nextGroup and prevGroup find the group strictly after or before a tick", () => {
    const tl = quarterTimeline(60);
    expect(nextGroup(tl, 0)).toBe(1);
    expect(nextGroup(tl, 1)).toBe(1);
    expect(nextGroup(tl, 960)).toBe(2);
    expect(nextGroup(tl, 6720)).toBeUndefined();
    expect(nextGroup(tl, -3840)).toBe(0);
    expect(prevGroup(tl, 0)).toBeUndefined();
    expect(prevGroup(tl, 960)).toBe(0);
    expect(prevGroup(tl, 961)).toBe(1);
    expect(prevGroup(tl, 100000)).toBe(tl.groups.length - 1);
  });

  test("TR-5 stepping walks every group of every fixture", () => {
    let checked = 0;
    for (const name of listFixtures()) {
      let tl: Timeline;
      try {
        tl = compileFixture(name);
      } catch {
        continue; // not a compilable fixture (percussion, import failure)
      }
      if (tl.groups.length === 0) continue;
      checked++;
      let s = initialTransport(tl, { mode: "step" });
      for (let i = 0; i < tl.groups.length + 2; i++) {
        const before = s.tick;
        s = transport(s, { type: "step", direction: "forward", audioTime: 0 });
        expect(s.tick).toBeGreaterThanOrEqual(before);
      }
      expect(s.group).toBe(tl.groups.length - 1);
      expect(s.tick).toBe(tl.groups[tl.groups.length - 1]?.tick);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe("transport: TR-6 pause and play", () => {
  test("TR-6 pause then play resumes from the paused tick with a new anchor", () => {
    const tl = quarterTimeline(60);
    const playing = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    const paused = transport(playing, { type: "pause", audioTime: 2.5 });
    expect(paused.playing).toBe(false);
    expect(paused.tick).toBe(2400);
    expect(positionAt(paused, 99).tick).toBe(2400);
    const resumed = transport(paused, { type: "play", audioTime: 100 });
    expect(resumed.playing).toBe(true);
    expect(resumed.anchor).toEqual({ audioTime: 100, tick: 2400 });
    expect(positionAt(resumed, 101).tick).toBe(3360);
  });

  test("TR-6 pause keeps the loop wrap: the paused tick is the wrapped position", () => {
    const tl = quarterTimeline(60);
    const s = run(
      initialTransport(tl),
      { type: "setLoop", loop: { a: BAR, b: 2 * BAR }, audioTime: 0 },
      { type: "play", audioTime: 0 },
      { type: "pause", audioTime: 9 },
    );
    expect(s.tick).toBe(BAR + 960);
  });

  test("TR-6 playing at the end restarts from the beginning", () => {
    const tl = quarterTimeline(60);
    const done = run(initialTransport(tl), { type: "seek", target: { kind: "tick", tick: tl.endTick }, audioTime: 0 });
    const s = transport(done, { type: "play", audioTime: 5 });
    expect(positionAt(s, 5).tick).toBe(0);
  });
});

describe("transport: TR-7 seek", () => {
  test("TR-7 seek to a bar sets the tick to that bar's start in both modes", () => {
    const tl = quarterTimeline(60);
    for (const mode of ["metric", "step"] as const) {
      const s0 = initialTransport(tl, { mode });
      tl.bars.forEach((bar, i) => {
        const s = transport(s0, { type: "seek", target: { kind: "bar", bar: i }, audioTime: 3 });
        expect(s.tick).toBe(bar.startTick);
        expect(s.anchor.tick).toBe(bar.startTick);
        expect(positionAt(s, 3).tick).toBe(bar.startTick);
        expect(positionAt(s, 3).bar).toBe(i);
      });
      // clamps to the last bar
      const last = transport(s0, { type: "seek", target: { kind: "bar", bar: 99 }, audioTime: 0 });
      expect(last.tick).toBe(tl.bars[tl.bars.length - 1]?.startTick);
    }
  });

  test("TR-7 seeking while playing keeps playing from the new place", () => {
    const tl = quarterTimeline(60);
    const s = run(
      initialTransport(tl),
      { type: "play", audioTime: 0 },
      { type: "seek", target: { kind: "bar", bar: 2 }, audioTime: 1 },
    );
    expect(s.playing).toBe(true);
    expect(positionAt(s, 1).tick).toBe(2 * BAR);
    expect(positionAt(s, 2).tick).toBe(2 * BAR + 960);
  });

  test("TR-7 seek to a tick or a group", () => {
    const tl = quarterTimeline(60);
    const s0 = initialTransport(tl);
    expect(transport(s0, { type: "seek", target: { kind: "tick", tick: 1234 }, audioTime: 0 }).tick).toBe(1234);
    expect(transport(s0, { type: "seek", target: { kind: "tick", tick: -5 }, audioTime: 0 }).tick).toBe(0);
    expect(transport(s0, { type: "seek", target: { kind: "tick", tick: 1e9 }, audioTime: 0 }).tick).toBe(tl.endTick);
    const g = transport(s0, { type: "seek", target: { kind: "group", group: 3 }, audioTime: 0 });
    expect(g.tick).toBe(tl.groups[3]?.tick);
    expect(g.group).toBe(3);
  });

  test("TR-7 switching mode keeps the position, loop and speed", () => {
    const tl = quarterTimeline(60);
    const s = run(
      initialTransport(tl),
      { type: "setSpeed", speed: 0.5, audioTime: 0 },
      { type: "setLoop", loop: { a: BAR, b: 2 * BAR }, audioTime: 0 },
      { type: "play", audioTime: 0 },
      { type: "setMode", mode: "step", audioTime: 2 },
    );
    expect(s.mode).toBe("step");
    expect(s.playing).toBe(false);
    expect(s.tick).toBe(960);
    expect(s.speed).toBe(0.5);
    expect(s.loop).toEqual({ a: BAR, b: 2 * BAR });
  });
});

describe("transport: TR-8 purity", () => {
  const tl = quarterTimeline(60);
  const time = fc.double({ min: 0, max: 1000, noNaN: true });
  const loopPoint = fc.integer({ min: -100, max: 16000 });
  const action: fc.Arbitrary<TransportAction> = fc.oneof(
    time.map((audioTime): TransportAction => ({ type: "play", audioTime })),
    time.map((audioTime): TransportAction => ({ type: "pause", audioTime })),
    time.map((audioTime): TransportAction => ({ type: "tick", audioTime })),
    fc
      .tuple(fc.constantFrom("forward", "back"), time)
      .map(([direction, audioTime]): TransportAction => ({ type: "step", direction, audioTime })),
    fc.tuple(fc.double({ min: -1, max: 3, noNaN: true }), time).map(
      ([speed, audioTime]): TransportAction => ({ type: "setSpeed", speed, audioTime }),
    ),
    fc
      .tuple(fc.option(fc.tuple(loopPoint, loopPoint), { nil: null }), time)
      .map(([l, audioTime]): TransportAction => ({
        type: "setLoop",
        loop: l === null ? null : { a: l[0], b: l[1] },
        audioTime,
      })),
    fc.tuple(fc.constantFrom("metric", "step"), time).map(
      ([mode, audioTime]): TransportAction => ({ type: "setMode", mode, audioTime }),
    ),
    fc.tuple(fc.constantFrom<CountInBars>(0, 1, 2), time).map(
      ([countIn, audioTime]): TransportAction => ({ type: "setCountIn", countIn, audioTime }),
    ),
    fc
      .tuple(
        fc.oneof(
          fc.integer({ min: -100, max: 20000 }).map((tick) => ({ kind: "tick" as const, tick })),
          fc.integer({ min: -2, max: 8 }).map((bar) => ({ kind: "bar" as const, bar })),
          fc.integer({ min: -2, max: 12 }).map((group) => ({ kind: "group" as const, group })),
        ),
        time,
      )
      .map(([target, audioTime]): TransportAction => ({ type: "seek", target, audioTime })),
  );

  test("TR-8 the reducer never mutates its input state or action", () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 12 }), time, (actions, probe) => {
        let state = initialTransport(tl, { countIn: 1 });
        for (const a of actions) {
          const stateBefore = structuredClone(state);
          const actionBefore = structuredClone(a);
          // A frozen copy throws on any write; the clone comparison catches the rest.
          const frozenState = deepFreeze(structuredClone(state));
          const frozenAction = deepFreeze(structuredClone(a));
          const next = transport(frozenState, frozenAction);
          expect(state).toEqual(stateBefore);
          expect(a).toEqual(actionBefore);
          expect(next).not.toBe(state);
          const posBefore = structuredClone(next);
          positionAt(deepFreeze(structuredClone(next)), probe);
          expect(next).toEqual(posBefore);
          state = next;
        }
      }),
      fcParams,
    );
  });

  test("TR-8 returned states are frozen and share no mutable structure with the input", () => {
    const s0 = initialTransport(tl);
    expect(Object.isFrozen(s0)).toBe(true);
    const s1 = transport(s0, { type: "setLoop", loop: { a: 0, b: BAR }, audioTime: 0 });
    expect(Object.isFrozen(s1)).toBe(true);
    expect(Object.isFrozen(s1.anchor)).toBe(true);
    expect(s0.loop).toBeUndefined();
  });

  test("TR-8 initialTransport leaves the timeline untouched", () => {
    const fresh = quarterTimeline(60);
    const frozen = deepFreeze(structuredClone(fresh));
    const s = initialTransport(frozen);
    expect(s.timing.groupTicks).toEqual(fresh.groups.map((g) => g.tick));
    expect(s.timing.barStarts).toEqual(fresh.bars.map((b) => b.startTick));
    expect(s.timing.endTick).toBe(fresh.endTick);
    expect(frozen).toEqual(fresh);
  });
});

describe("transport: WP-22 gate fixes", () => {
  test("a non-finite audioTime leaves the state unchanged for every action", () => {
    const tl = quarterTimeline(60);
    const playing = transport(initialTransport(tl), { type: "play", audioTime: 0 });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const actions: TransportAction[] = [
        { type: "play", audioTime: bad },
        { type: "pause", audioTime: bad },
        { type: "seek", target: { kind: "bar", bar: 1 }, audioTime: bad },
        { type: "step", direction: "forward", audioTime: bad },
        { type: "setSpeed", speed: 0.5, audioTime: bad },
        { type: "setLoop", loop: { a: BAR, b: 2 * BAR }, audioTime: bad },
        { type: "setMode", mode: "step", audioTime: bad },
        { type: "setCountIn", countIn: 1, audioTime: bad },
        { type: "tick", audioTime: bad },
      ];
      for (const a of actions) {
        expect(transport(playing, a)).toBe(playing);
      }
    }
  });

  test("positionAt with a non-finite audioTime is the position at the anchor", () => {
    const tl = quarterTimeline(60);
    const looped = run(
      initialTransport(tl),
      { type: "setLoop", loop: { a: BAR, b: 2 * BAR }, audioTime: 0 },
      { type: "play", audioTime: 5 },
    );
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(positionAt(looped, bad)).toEqual(positionAt(looped, 5));
    }
  });

  test("play with the tick at or past B of a set loop starts from A", () => {
    const tl = quarterTimeline(60);
    const loop = { a: BAR, b: 2 * BAR };
    const atB = run(
      initialTransport(tl),
      { type: "seek", target: { kind: "tick", tick: 3 * BAR }, audioTime: 0 },
      { type: "setLoop", loop, audioTime: 0 },
      { type: "play", audioTime: 1 },
    );
    expect(atB.tick).toBe(BAR);
    expect(positionAt(atB, 1).tick).toBe(BAR);
    const atEnd = run(
      initialTransport(tl),
      { type: "seek", target: { kind: "tick", tick: tl.endTick }, audioTime: 0 },
      { type: "setLoop", loop, audioTime: 0 },
      { type: "play", audioTime: 1 },
    );
    expect(atEnd.tick).toBe(BAR);
    const beforeA = run(
      initialTransport(tl),
      { type: "setLoop", loop, audioTime: 0 },
      { type: "seek", target: { kind: "tick", tick: 960 }, audioTime: 0 },
      { type: "play", audioTime: 1 },
    );
    expect(beforeA.tick).toBe(960);
  });
});

describe("transport: WP-22 step-mode motion at nominal tempo (J29)", () => {
  const tl = quarterTimeline(60);
  const ticks = tl.groups.map((g) => g.tick);

  test("a step plays the group's motion at nominal tempo, then holds just before the next group", () => {
    const s = transport(initialTransport(tl, { mode: "step" }), { type: "step", direction: "forward", audioTime: 10 });
    const g = s.tick;
    expect(g).toBe(ticks[1]);
    expect(ticks[2]).toBe(g + 960);
    expect(positionAt(s, 10).tick).toBe(g);
    expect(positionAt(s, 10.25).tick).toBe(g + 240);
    expect(positionAt(s, 15).tick).toBe(g + 959);
    expect(s.tick).toBe(g);
    expect(s.playing).toBe(false);
  });

  test("a seek lands on a group and plays its motion the same way", () => {
    const s = transport(initialTransport(tl, { mode: "step" }), {
      type: "seek",
      target: { kind: "group", group: 1 },
      audioTime: 2,
    });
    expect(positionAt(s, 2.5).tick).toBe((ticks[1] as number) + 480);
  });

  test("the last group clamps at endTick - 1", () => {
    const s = transport(initialTransport(tl, { mode: "step" }), {
      type: "seek",
      target: { kind: "group", group: ticks.length - 1 },
      audioTime: 0,
    });
    expect(positionAt(s, 1000).tick).toBe(s.timing.endTick - 1);
  });

  test("the speed setting does not affect step-mode motion", () => {
    const slow = run(
      initialTransport(tl, { mode: "step" }),
      { type: "setSpeed", speed: 0.25, audioTime: 0 },
      { type: "step", direction: "forward", audioTime: 10 },
    );
    expect(positionAt(slow, 10.25).tick).toBe(slow.tick + 240);
  });

  test("stepping back after motion goes to the previous group, not the current one", () => {
    const s = run(
      initialTransport(tl, { mode: "step" }),
      { type: "step", direction: "forward", audioTime: 0 },
      { type: "step", direction: "forward", audioTime: 1 },
      { type: "step", direction: "back", audioTime: 5 },
    );
    expect(s.tick).toBe(ticks[1]);
  });
});
