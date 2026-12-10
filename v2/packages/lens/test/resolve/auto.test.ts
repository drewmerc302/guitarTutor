import { describe, expect, test } from "vitest";
import type { HandPosition, Lens, LensTrack, Timeline } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { loadFixture } from "@gt/testkit";
import { compile, handPositions } from "@gt/timeline";
import { autoLens } from "../../src/resolve/index.js";
import { key, line } from "./helpers.js";

function fixtureTimeline(name: string): Timeline {
  const fixture = loadFixture(name);
  const imported = importScore(new TextEncoder().encode(fixture.source), { filename: `${name}.atex` });
  if (!imported.ok) throw new Error(`import failed: ${imported.reason}`);
  const score = imported.value.score;
  const trackId = score.tracks[fixture.meta.track]?.id ?? imported.value.report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error("no track");
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`compile failed: ${compiled.reason}`);
  return compiled.value;
}

const named = (t: LensTrack) =>
  t.map((s) => ({
    startTick: s.startTick,
    endTick: s.endTick,
    title: s.title,
    scale: s.lens.scale,
    position: s.lens.position,
  }));

const hand = (startTick: number, endTick: number, anchorFret: number): HandPosition => ({
  startTick,
  endTick,
  anchorFret,
  span: 4,
});

describe("autoLens", () => {
  test("LE-5 the 12-bar B minor blues fixture yields the hand-written segments with titles", () => {
    const tl = fixtureTimeline("blues-12bar-bm");
    const withHands: Timeline = { ...tl, hands: handPositions(tl) };
    const fixture = loadFixture("blues-12bar-bm");
    const expected = fixture.lens?.segments ?? [];
    expect(expected).toHaveLength(3);
    if (fixture.meta.key === undefined) throw new Error("fixture has no key");
    const track = autoLens(withHands, fixture.meta.key);
    expect(named(track)).toEqual(
      expected.map((s) => ({
        startTick: s.startTick,
        endTick: s.endTick,
        title: s.title,
        scale: s.lens.scale,
        position: s.lens.position,
      })),
    );
    expect(track.map((s) => s.lens)).toEqual(expected.map((s) => s.lens));
    expect(track.every((s) => !s.pinned)).toBe(true);
  });

  test("segments are contiguous from 0 to the timeline end, even when the first hand starts later", () => {
    const tl = line(
      [null, null, { s: 3, f: 7 }, { s: 3, f: 9 }, { s: 3, f: 11 }, { s: 3, f: 14 }],
      [hand(960, 1920, 7), hand(1920, 2880, 11)],
    );
    const track = autoLens(tl, key("B", "aeolian"));
    expect(track.map((s) => [s.startTick, s.endTick])).toEqual([
      [0, 1920],
      [1920, tl.endTick],
    ]);
    expect(track.map((s) => s.lens.position?.id)).toEqual(["box-1", "box-3"]);
  });

  test("a span without fretted notes extends the previous segment; a leading one extends the next", () => {
    const hands = [hand(0, 960, 7), hand(960, 1920, 7), hand(1920, 2880, 11)];
    const mid = line([{ s: 3, f: 7 }, { s: 3, f: 9 }, null, null, { s: 3, f: 11 }, { s: 3, f: 14 }], hands);
    const t1 = autoLens(mid, key("B", "aeolian"));
    expect(t1.map((s) => [s.startTick, s.endTick, s.lens.position?.id])).toEqual([
      [0, 1920, "box-1"],
      [1920, mid.endTick, "box-3"],
    ]);
    const lead = line([null, null, { s: 3, f: 11 }, { s: 3, f: 14 }], hands);
    const t2 = autoLens(lead, key("B", "aeolian"));
    expect(t2.map((s) => [s.startTick, s.endTick, s.lens.position?.id])).toEqual([
      [0, lead.endTick, "box-3"],
    ]);
  });

  test("hand positions given out of order are read in tick order", () => {
    const tl = line(
      [{ s: 3, f: 7 }, { s: 3, f: 9 }, { s: 3, f: 11 }, { s: 3, f: 14 }],
      [hand(960, 1920, 11), hand(0, 960, 7)],
    );
    expect(autoLens(tl, key("B", "aeolian")).map((s) => s.lens.position?.id)).toEqual(["box-1", "box-3"]);
  });

  test("a timeline with no hand positions is one span; one with no fretted notes has no track", () => {
    const tl = line([{ s: 3, f: 7 }, { s: 3, f: 9 }], []);
    const track = autoLens(tl, key("B", "aeolian"));
    expect(track).toHaveLength(1);
    expect(track[0]).toMatchObject({
      startTick: 0,
      endTick: tl.endTick,
      title: "B minor pentatonic, box 1 (E shape)",
    });
    expect(autoLens(line([{ s: 3, f: 0 }], []), key("B", "aeolian"))).toEqual([]);
    expect(autoLens(line([], []), key("B", "aeolian"))).toEqual([]);
  });

  test("a lick an octave up maps to the same box id", () => {
    const tl = line(
      [{ s: 3, f: 19 }, { s: 3, f: 21 }, { s: 2, f: 19 }, { s: 2, f: 22 }],
      [hand(0, 1920, 19)],
    );
    const track = autoLens(tl, key("B", "aeolian"));
    expect(track.map((s) => s.lens.position?.id)).toEqual(["box-1"]);
    expect(track[0]?.lens.position?.octave).toBe(1);
  });

  test("an octave-shifted choice sets position.octave; an unshifted one omits the field", () => {
    // A minor pentatonic box 1 is frets 5 to 8; 17 to 20 is the same pattern one octave up.
    const up = line(
      [{ s: 6, f: 17 }, { s: 6, f: 20 }, { s: 5, f: 17 }, { s: 5, f: 19 }],
      [hand(0, 1920, 17)],
    );
    const shifted = autoLens(up, key("A", "aeolian"))[0];
    expect(shifted?.lens.position).toEqual({ system: "box", id: "box-1", octave: 1 });
    expect(shifted?.title).toBe("A minor pentatonic, box 1 (E shape)");
    const down = line([{ s: 6, f: 5 }, { s: 6, f: 8 }, { s: 5, f: 5 }, { s: 5, f: 7 }], [hand(0, 1920, 5)]);
    const plain = autoLens(down, key("A", "aeolian"))[0];
    expect(plain?.lens.position).toEqual({ system: "box", id: "box-1" });
    expect(plain?.lens.position).not.toHaveProperty("octave");
  });

  test("ties go to the pattern already in use", () => {
    // A minor pentatonic: string 2 fret 8 (G) is in box 1 (frets 5 to 8) and box 2 (frets 8 to 10).
    const hands = [hand(0, 960, 9), hand(960, 1920, 8)];
    const tl = line([{ s: 2, f: 10 }, { s: 2, f: 10 }, { s: 2, f: 8 }, { s: 2, f: 8 }], hands);
    const track = autoLens(tl, key("A", "aeolian"));
    expect(track.map((s) => s.lens.position?.id)).toEqual(["box-2", "box-2"]);
    const tie = line([{ s: 2, f: 8 }, { s: 2, f: 8 }], hands.slice(0, 1));
    expect(autoLens(tie, key("A", "aeolian")).map((s) => s.lens.position?.id)).toEqual(["box-1"]);
  });

  test("major keys use the major pentatonic; notes no box holds fall back to CAGED", () => {
    const major = line([{ s: 3, f: 9 }, { s: 3, f: 11 }], []);
    const t = autoLens(major, key("C", "ionian"));
    expect(t[0]?.lens.scale).toBe("major-pentatonic");
    expect(t[0]?.title).toMatch(/^C major pentatonic, box \d \([CAGED] shape\)$/);
    // F and B are not in the pentatonic, so no box covers the whole span; CAGED holds them.
    const full = line(
      [{ s: 3, f: 5 }, { s: 3, f: 7 }, { s: 2, f: 1 }, { s: 2, f: 3 }, { s: 1, f: 1 }, { s: 1, f: 3 }],
      [hand(0, 2880, 1)],
    );
    const f = autoLens(full, key("C", "ionian"));
    expect(f).toHaveLength(1);
    expect(f[0]?.lens.position?.system).toBe("caged");
    expect(f[0]?.lens.scale).toBe("ionian");
    expect(f[0]?.title).toMatch(/^C ionian, [CAGED] shape$/);
  });

  test("minor-third modes use the minor pentatonic; defaults and immutability", () => {
    const k = key("D", "dorian");
    const tl = line([{ s: 4, f: 5 }, { s: 4, f: 7 }], []);
    const before = JSON.stringify(k);
    const track = autoLens(tl, k);
    expect(JSON.stringify(k)).toBe(before);
    const l = track[0]?.lens as Lens;
    expect(l).toMatchObject({
      scale: "minor-pentatonic",
      degreesRelativeTo: "key",
      labels: "degree",
      colorBy: "role",
      ghosts: false,
    });
    expect(l.key).toEqual(k);
    expect(l.key).not.toBe(k);
    expect(Object.isFrozen(track)).toBe(true);
    expect(Object.isFrozen(track[0])).toBe(true);
    expect(Object.isFrozen(l.position)).toBe(true);
  });

  test("span membership is exact: duplicate hand starts, and NaN, Infinity and negative ticks are in no span (or in the span the [from, to) rule gives)", () => {
    const base = line([{ s: 3, f: 7 }, { s: 3, f: 9 }, { s: 3, f: 11 }, { s: 3, f: 14 }], []);
    const [a, b, c, d] = base.events;
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error("fixture");
    const tl: Timeline = {
      ...base,
      events: [
        { ...a, tick: -10 },
        { ...b, tick: Number.NaN },
        { ...c, tick: Number.POSITIVE_INFINITY },
        { ...a, tick: 0 },
        { ...b, tick: 480 },
        { ...c, tick: 960 },
        { ...d, tick: 1440 },
      ],
      hands: [hand(0, 480, 7), hand(480, 480, 7), hand(480, 960, 7), hand(960, 1920, 11)],
    };
    const track = autoLens(tl, key("B", "aeolian"));
    expect(track.map((s) => [s.startTick, s.endTick, s.lens.position?.id])).toEqual([
      [0, 480, "box-1"],
      [480, 960, "box-1"],
      [960, tl.endTick, "box-3"],
    ]);
  });

  test("a hand position that starts below zero still owns the notes in its span (the first span is [0, next start), empty here)", () => {
    const base = line([{ s: 3, f: 7 }, { s: 3, f: 9 }], []);
    const [a, b] = base.events;
    if (a === undefined || b === undefined) throw new Error("fixture");
    const tl: Timeline = {
      ...base,
      events: [{ ...a, tick: -1 }, { ...b, tick: -1 }],
      hands: [hand(-1, 480, 7), hand(-1, 960, 7)],
    };
    const track = autoLens(tl, key("B", "aeolian"));
    expect(track.map((s) => s.lens.position?.id)).toEqual(["box-1"]);
  });

  test("scales linearly in the number of events and hand positions (4x the input costs well under 8x the time)", () => {
    const tl = fixtureTimeline("blues-12bar-bm");
    const tile = tl.endTick;
    const tiled = (events: number): Timeline => {
      const reps = Math.ceil(events / tl.events.length);
      const all = Array.from({ length: reps }, (_, r) => tl.events.map((e) => ({ ...e, tick: e.tick + r * tile }))).flat();
      const endTick = tile * reps;
      // One hand position per four distinct ticks (a dense file has thousands; handPositions merges this tiling to a few).
      const starts = [...new Set(all.map((e) => e.tick))].filter((_, i) => i % 4 === 0);
      return { ...tl, events: all, endTick, hands: starts.map((t, i) => hand(t, starts[i + 1] ?? endTick, 7)) };
    };
    const timed = (t: Timeline): number => {
      const t0 = performance.now();
      const track = autoLens(t, key("B", "aeolian"));
      const ms = performance.now() - t0;
      expect(track.length).toBeGreaterThan(0);
      return ms;
    };
    const small = tiled(5_000);
    const large = tiled(20_000);
    expect(large.hands.length).toBeGreaterThan(2_000);
    timed(small); // warm-up
    const best = (t: Timeline): number => Math.min(timed(t), timed(t));
    const ratio = best(large) / best(small);
    // Linear work gives about 4; the quadratic per-hand filter gave about 16.
    expect(ratio).toBeLessThan(8);
  });

  test("a key mode that is not an own scale key returns an empty track instead of throwing", () => {
    const t = line([{ s: 1, f: 5 }], [hand(0, 1920, 5)]);
    for (const mode of ["constructor", "__proto__", "toString"]) {
      expect(autoLens(t, { ...key("A", "aeolian"), mode: mode as never })).toEqual([]);
    }
  });
});
