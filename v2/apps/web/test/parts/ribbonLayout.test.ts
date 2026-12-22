import { describe, expect, it } from "vitest";
import { barAt, nearestStop, pagePlace, pageWidth, ribbonHeight, SIXTEENTH_PX, stepStop, stopName, stopsOf, stretchAt, ticksInViewFor } from "../../src/parts/ribbonLayout";
import { ribbonOf, spanOf } from "./support/piece";

const BAR = 3840;
const span = spanOf(0, 4);
const vm = ribbonOf(span, 0);
const stops = stopsOf(vm.bars, span);

describe("page", () => {
  it("shows two bars across the width, one in Stage, and the whole window in a preview", () => {
    expect(pageWidth(span, 1180, "full")).toBe(2360);
    expect(pageWidth(span, 1180, "compact")).toBe(4720);
    expect(pageWidth(span, 1180, "full", 4 * BAR)).toBe(1180);
    const still = pageWidth(span, 760, "still");
    expect(still).toBeLessThan(760);
    expect(still).toBeGreaterThan(700);
  });

  it("moves under a playhead that stands still", () => {
    const at = (tick: number): { page: number; playhead: number } => pagePlace(ribbonOf(span, tick), 1180, 2360, "full", false);
    const [a, b] = [at(1000), at(1100)];
    expect(a.playhead).toBe(b.playhead);
    // 100 ticks of the 7680 across 1180 px.
    expect(a.page - b.page).toBeCloseTo((100 * 1180) / 7680, 6);
  });

  it("puts the note that sounds under the playhead, whatever the window", () => {
    for (const from of [0, 1]) {
      const s = spanOf(from, 4);
      const ribbon = ribbonOf(s, BAR + 960);
      const wide = pageWidth(s, 1180, "full");
      const { page, playhead } = pagePlace(ribbon, 1180, wide, "full", false);
      const note = ribbon.bars.flatMap((b) => b.columns).find((c) => c.tick === BAR + 960);
      expect(page + (note?.x ?? Number.NaN) * wide).toBeCloseTo(playhead, 6);
    }
  });

  it("with reduced motion stands still through a bar while the playhead crosses it", () => {
    const at = (tick: number): { page: number; playhead: number } => pagePlace(ribbonOf(span, tick), 1180, 2360, "full", true);
    const [first, later, next] = [at(BAR), at(BAR + 1920), at(2 * BAR)];
    expect(later.page).toBe(first.page);
    expect(later.playhead - first.playhead).toBeCloseTo(295, 6);
    expect(first.page - next.page).toBeCloseTo(590, 6);
    expect(next.playhead).toBeCloseTo(first.playhead, 6);
  });

  it("leaves room for the neck: 6 strings take no more than 204 px", () => {
    expect(ribbonHeight(6)).toBeLessThanOrEqual(204);
    expect(ribbonHeight(4)).toBeLessThan(ribbonHeight(6));
  });

  it("finds the bar, and takes a bar line as the start of the next", () => {
    expect(barAt(vm.bars, 0)?.index).toBe(0);
    expect(barAt(vm.bars, 0.2499)?.index).toBe(0);
    expect(barAt(vm.bars, 0.25)?.index).toBe(1);
    expect(barAt(vm.bars, 1)?.index).toBe(3);
  });
});

describe("stops", () => {
  it("are every bar line and every note once, in order, at whole ticks", () => {
    expect(stops.slice(0, 6).map((s) => s.tick)).toEqual([0, 1920, 2400, 2880, 3360, BAR]);
    expect(stops.filter((s) => s.note === null).map((s) => s.tick)).toEqual([0, BAR, 2 * BAR, 3 * BAR, 4 * BAR]);
    expect(stops.every((s) => Number.isInteger(s.tick))).toBe(true);
  });

  it("snap to the nearest, and know the stretch a place is in", () => {
    expect(nearestStop(stops, 0.12)?.tick).toBe(1920);
    // Three quarters of the way to the second note: still the first note's stretch.
    expect(stretchAt(stops, 0.09)).toBe(0);
    expect(stretchAt(stops, 0.125)).toBe(1);
    expect(stretchAt(stops, 1), "the end of the window is the end of the last stretch").toBe(stops.length - 2);
  });

  it("step by a note or by a bar, and stop at the ends", () => {
    expect(stepStop(stops, BAR, 1, "note")?.tick).toBe(BAR + 480);
    expect(stepStop(stops, BAR, -1, "note")?.tick).toBe(3360);
    expect(stepStop(stops, BAR + 480, 1, "bar")?.tick).toBe(2 * BAR);
    expect(stepStop(stops, BAR + 480, -1, "bar")?.tick).toBe(BAR);
    expect(stepStop(stops, 4 * BAR, 1, "note")).toBeUndefined();
  });

  it("have names a player would use, for a start and for an end", () => {
    const at = (tick: number): (typeof stops)[number] => stops.find((s) => s.tick === tick) ?? { tick: -1, x: 0, bar: 0, note: null };
    expect(stopName(at(BAR), "start")).toBe("start of bar 2");
    expect(stopName(at(BAR), "end")).toBe("end of bar 1");
    expect(stopName(at(BAR + 480), "start")).toBe("bar 2, note 2");
    expect(stopName(at(4 * BAR), "end")).toBe("end of bar 4");
  });
});

describe("ticks in view", () => {
  const SIXTEENTH = 240;
  it("is two bars, or one in Stage, where a sixteenth note has room", () => {
    expect(ticksInViewFor(1180, "full")).toBe(2 * BAR);
    expect(ticksInViewFor(1180, "compact")).toBe(BAR);
    expect(ticksInViewFor(1024, "full")).toBe(2 * BAR);
  });

  it("is less on a narrow ribbon, round the playhead, so that the fret numbers of fast sixteenths never touch", () => {
    // Two figures are 20 px across: the line shows between them.
    expect(SIXTEENTH_PX).toBeGreaterThanOrEqual(30);
    for (const width of [304, 358, 374, 560, 844]) {
      const ticks = ticksInViewFor(width, "full");
      expect(ticks).toBeLessThan(2 * BAR);
      expect(width / (ticks / SIXTEENTH), String(width)).toBeGreaterThanOrEqual(SIXTEENTH_PX);
      expect(ticks, "never less than half a bar").toBeGreaterThanOrEqual(BAR / 2);
    }
  });
});
