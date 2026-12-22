import { describe, expect, it } from "vitest";
import { barAt, nearestBarLine, nearestStop, pagePlace, pageWidth, PLAYHEAD_NEAR, RIBBON_LEAST, ribbonCrop, ribbonHeight, SIXTEENTH_PX, stopsOf, ticksInViewFor } from "../../src/parts/ribbonLayout";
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

describe("the playhead near the left (CX-09)", () => {
  it("stands 30 percent across unless asked otherwise, and where it is asked to stand when it is", () => {
    const ribbon = ribbonOf(span, 1000);
    expect(pagePlace(ribbon, 1000, 2000, "full", false).playhead).toBe(300);
    expect(pagePlace(ribbon, 1000, 2000, "full", false, PLAYHEAD_NEAR).playhead).toBe(Math.round(1000 * PLAYHEAD_NEAR));
    expect(PLAYHEAD_NEAR).toBe(0.08);
  });

  it("puts the note that sounds under it, wherever it stands: more of what is ahead is on the page", () => {
    const ribbon = ribbonOf(span, BAR + 960);
    const wide = pageWidth(span, 1180, "full");
    const near = pagePlace(ribbon, 1180, wide, "full", false, PLAYHEAD_NEAR);
    const far = pagePlace(ribbon, 1180, wide, "full", false);
    const note = ribbon.bars.flatMap((b) => b.columns).find((c) => c.tick === BAR + 960);
    expect(near.page + (note?.x ?? Number.NaN) * wide).toBeCloseTo(near.playhead, 6);
    expect(1180 - near.playhead).toBeGreaterThan(1180 - far.playhead);
  });
});

describe("a tab in less height than it has (the tab never shrinks its digits)", () => {
  it("is whole where the room holds it, at its own scale", () => {
    expect(ribbonCrop(6, 203, 1)).toEqual({ height: 203, top: 0 });
    expect(ribbonCrop(6, 500, 1)).toEqual({ height: 203, top: 0 });
    const k = ribbonCrop(6, 203 * 1.6, 1.6);
    expect(k.height).toBeCloseTo(203 * 1.6, 5);
    expect(k.top).toBe(0);
  });

  it("loses its bar numbers first, keeping what is written over the notes, and then more of the top: the staff and its digits stay whole", () => {
    expect(ribbonCrop(6, 160, 1)).toEqual({ height: 160, top: 24 });
    expect(ribbonCrop(6, 129, 1)).toEqual({ height: 129, top: 53 });
    // The least it keeps is the staff and the digits on its first and last lines.
    expect(RIBBON_LEAST(6)).toBe(126);
    expect(ribbonCrop(6, 50, 1)).toEqual({ height: 126, top: 56 });
  });

  it("counts the cut in the pixels of the window: at S = 1.6 the same share is cut", () => {
    const c = ribbonCrop(6, 129 * 1.6, 1.6);
    expect(c.top).toBeCloseTo(53 * 1.6, 5);
    expect(c.height).toBeCloseTo(129 * 1.6, 5);
  });
});

describe("stops", () => {
  it("are every bar line and every note once, in order, at whole ticks", () => {
    expect(stops.slice(0, 6).map((s) => s.tick)).toEqual([0, 1920, 2400, 2880, 3360, BAR]);
    expect(stops.filter((s) => s.note === null).map((s) => s.tick)).toEqual([0, BAR, 2 * BAR, 3 * BAR, 4 * BAR]);
    expect(stops.every((s) => Number.isInteger(s.tick))).toBe(true);
  });

  it("snap to the nearest", () => {
    expect(nearestStop(stops, 0.12)?.tick).toBe(1920);
  });

  it("snap to bar lines for the ends of a loop: a start to the start of a bar, an end to the end of one, counted from 1", () => {
    const [a, b, c] = [vm.bars[0], vm.bars[1], vm.bars[2]];
    expect(nearestBarLine(vm.bars, (a?.x0 ?? 0) + 0.01, "start")).toBe(1);
    expect(nearestBarLine(vm.bars, (b?.x0 ?? 0) - 0.01, "start")).toBe(2);
    expect(nearestBarLine(vm.bars, (b?.x1 ?? 0) + 0.01, "end")).toBe(2);
    expect(nearestBarLine(vm.bars, (c?.x1 ?? 0) - 0.01, "end")).toBe(3);
    // Past either end of the page it is the bar at that end; a start is never the line that closes the last bar.
    expect(nearestBarLine(vm.bars, -5, "start")).toBe(1);
    expect(nearestBarLine(vm.bars, 5, "start")).toBe(4);
    expect(nearestBarLine(vm.bars, 5, "end")).toBe(4);
    expect(nearestBarLine([], 0.5, "end")).toBeUndefined();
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
