import { describe, expect, it } from "vitest";
import type { AudioEvent, GuitarAudioEvent, LensTrack, LoopRange, ResolvedLensTrack } from "@gt/contracts";
import { frameAt, lensTitle, resolveLens } from "@gt/lens";
import { positionAt, ticksToSeconds } from "@gt/timeline";
import type { Runtime } from "../../src/transport";
import { rig, tickOfId, type Rig } from "./harness";

const BLUES = "blues-12bar-bm";
const isGuitar = (e: AudioEvent): e is GuitarAudioEvent => e.voice === "guitar";

/** A loop from the second group of bar 3 to the second last group of bar 4: both ends inside a bar. */
function insideBars(r: Rig): LoopRange {
  const { bars, groups } = r.timeline;
  const inBar = (i: number): number[] => {
    const b = bars[i];
    return groups.map((g) => g.tick).filter((t) => b !== undefined && t > b.startTick && t < b.endTick);
  };
  const a = inBar(2)[0];
  const b = inBar(3).at(-1);
  if (a === undefined || b === undefined) throw new Error("the fixture has no notes inside bars 3 and 4");
  return { a, b };
}

const loopOf = (runtime: Runtime): LoopRange | undefined => runtime.getSnapshot().transport.loop;

describe("setLoop in ticks", () => {
  it("takes ends that fall inside bars as they are when they are on notes", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    r.runtime.setLoop(range);
    expect(loopOf(r.runtime)).toEqual(range);
    expect(r.timeline.bars.some((b) => b.startTick === range.a || b.startTick === range.b)).toBe(false);
    r.runtime.setLoop(null);
    expect(loopOf(r.runtime)).toBeUndefined();
  });

  it("wraps from B to A in the sound and in the picture", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    r.runtime.setLoop(range);
    r.runtime.seek({ kind: "tick", tick: range.a });
    const shown: number[] = [];
    r.runtime.subscribe(() => shown.push(r.runtime.getSnapshot().position.tick));
    r.runtime.play();
    r.world.seconds(12);

    // Picture: never outside the loop, and back near A at least twice.
    expect(Math.min(...shown)).toBeGreaterThanOrEqual(range.a);
    expect(Math.max(...shown)).toBeLessThan(range.b);
    expect(shown.filter((t, i) => i > 0 && t < (shown[i - 1] as number)).length).toBeGreaterThanOrEqual(2);

    // Sound: only notes of the loop, none ringing over B, each where positionAt puts it.
    const state = r.runtime.getSnapshot().transport;
    const aS = ticksToSeconds(r.timeline.tempo, range.a);
    const bS = ticksToSeconds(r.timeline.tempo, range.b);
    const length = bS - aS;
    const guitar = r.sink.handedOver().filter((h) => isGuitar(h.event));
    const passes = new Map<string, number>();
    for (const h of guitar) {
      const id = (h.event as GuitarAudioEvent).eventId;
      const tick = tickOfId(id);
      expect(tick).toBeGreaterThanOrEqual(range.a);
      expect(tick).toBeLessThan(range.b);
      const pass = Math.max(0, Math.floor((h.event.time - aS + 1e-9) / length));
      expect(h.event.time + h.event.duration).toBeLessThanOrEqual(bS + pass * length + 1e-9);
      const d = Math.abs(ticksToSeconds(r.timeline.tempo, positionAt(state, h.start).tick) - ticksToSeconds(r.timeline.tempo, tick));
      expect(Math.min(d, Math.abs(d - length))).toBeLessThan(1e-6);
      passes.set(id, (passes.get(id) ?? 0) + 1);
    }
    expect(Math.max(...passes.values())).toBeGreaterThanOrEqual(3);
    expect(r.sink.late).toEqual([]);
  });

  it("the last notes before B show the first notes at A as coming next (FR-14)", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    const { groups, events } = r.timeline;
    const last = groups.filter((g) => g.tick < range.b).at(-1);
    const first = groups.find((g) => g.tick === range.a);
    if (last === undefined || first === undefined) throw new Error("no groups in the loop");
    r.runtime.setLookahead("next");
    r.runtime.setLoop(range);
    r.runtime.seek({ kind: "tick", tick: last.tick });
    const next = r.runtime.getSnapshot().frame.upcoming.filter((u) => u.next);
    expect(next.map((u) => u.eventId).sort()).toEqual(first.events.map((i) => events[i]?.id).sort());
  });

  it("an end between two notes moves outward to the nearest note or bar line, so nothing chosen is cut", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    r.runtime.setLoop({ a: range.a + 1, b: range.b - 1 });
    expect(loopOf(r.runtime)).toEqual(range);
  });

  it("a reversed range is turned round and one that runs past the piece is cut to it", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    r.runtime.setLoop({ a: range.b, b: range.a });
    expect(loopOf(r.runtime)).toEqual(range);
    r.runtime.setLoop({ a: -5000, b: 10_000_000 });
    expect(loopOf(r.runtime)).toEqual({ a: 0, b: r.timeline.endTick });
  });

  it("an empty range, one wholly outside the piece, or one that is not numbers leaves the loop alone", () => {
    const r = rig(BLUES);
    const range = insideBars(r);
    const end = r.timeline.endTick;
    r.runtime.setLoop(range);
    for (const bad of [
      { a: range.a, b: range.a },
      { a: -200, b: -100 },
      { a: -200, b: 0 },
      { a: end, b: end + 960 },
      { a: Number.NaN, b: range.b },
      { a: 0, b: Number.POSITIVE_INFINITY },
    ]) {
      expect(() => r.runtime.setLoop(bad)).not.toThrow();
      expect(loopOf(r.runtime)).toEqual(range);
    }
  });
});

/** The piece's lens track replaced by one whole-neck scale lens over the whole piece. */
function pinned(r: Rig): { track: LensTrack; resolved: ResolvedLensTrack } {
  const { timeline, key } = r.piece;
  const lens = { key, scale: "dorian", degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false } as const;
  const resolved = resolveLens(timeline.instrument, lens);
  if (!resolved.ok) throw new Error(resolved.reason);
  const title = lensTitle(lens, timeline.instrument);
  return { track: [{ startTick: 0, endTick: timeline.endTick, lens, title, pinned: true }], resolved: [resolved.value] };
}

describe("setLens", () => {
  it("while playing: the next frame shows the new lens, and the clock, the position, the loop and the sound are untouched", () => {
    const make = (swap: boolean): Rig => {
      const r = rig(BLUES);
      r.runtime.setLoop({ fromBar: 0, toBar: 3 });
      r.runtime.play();
      r.world.seconds(2);
      if (swap) {
        // Publish first: the scheduler renews the state object between frames, and the snapshot below must hold the current one.
        r.runtime.setLookahead("next");
        const calls = r.sink.calls.length;
        const before = r.runtime.getSnapshot();
        const next = pinned(r);
        r.runtime.setLens(next.track, next.resolved);
        const after = r.runtime.getSnapshot();
        expect(after.transport).toBe(before.transport);
        expect(after.frame.title).toBe(next.track[0]?.title);
        expect(after.frame.title).not.toBe(before.frame.title);
        expect(r.sink.calls.length).toBe(calls);
      }
      r.world.seconds(8);
      return r;
    };
    const swapped = make(true);
    const plain = make(false);
    // Exactly the events of a run in which the lens was never changed: no gap, no double note.
    expect(swapped.sink.handedOver()).toEqual(plain.sink.handedOver());
    expect(swapped.sink.calls.map((c) => c.kind)).toEqual(plain.sink.calls.map((c) => c.kind));
    const a = swapped.runtime.getSnapshot();
    const b = plain.runtime.getSnapshot();
    expect(a.position).toEqual(b.position);
    expect(a.camera).toEqual(b.camera);
    expect(a.transport).toEqual(b.transport);
    const next = pinned(swapped);
    expect(a.frame).toEqual(frameAt(swapped.timeline, next.track, next.resolved, a.position.tick, { lookahead: "next", loop: loopOf(swapped.runtime) as LoopRange }));
  });

  it("while paused it publishes the new lens at the same position", () => {
    const r = rig(BLUES);
    r.runtime.seek({ kind: "bar", bar: 4 });
    const before = r.runtime.getSnapshot();
    const next = pinned(r);
    let told = 0;
    r.runtime.subscribe(() => told++);
    r.runtime.setLens(next.track, next.resolved);
    expect(told).toBe(1);
    const after = r.runtime.getSnapshot();
    expect(after.position).toEqual(before.position);
    expect(after.playing).toBe(false);
    expect(after.frame.title).toBe(next.track[0]?.title);
  });

  it("ignores a resolved list whose length does not match the track", () => {
    const r = rig(BLUES);
    const before = r.runtime.getSnapshot();
    const next = pinned(r);
    expect(() => r.runtime.setLens(next.track, [])).not.toThrow();
    r.runtime.setLens(next.track, [...next.resolved, ...next.resolved]);
    expect(r.runtime.getSnapshot().frame.title).toBe(before.frame.title);
    r.runtime.dispose();
    expect(() => r.runtime.setLens(next.track, next.resolved)).not.toThrow();
  });
});
