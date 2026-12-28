import type { FretEventId, RibbonColumn, StringNumber } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { barAt, draggedBarLine, endRange, endValue, keyedEnd, movedEnd, nearestBarLine, nearestStop, numberBoxes, numberSide, pagePlace, pageWidth, PLAYHEAD_NEAR, ribbonHeight, ribbonNeeds, ribbonTrim, trimmedHeight, both, NO_NEEDS, sameNeeds, SIXTEENTH_PX, stopsOf, tapStop, ticksInViewFor } from "../../src/parts/ribbonLayout";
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

describe("a tab trimmed to what its bars need (CX-05, short windows)", () => {
  const bars = [
    { index: 0, sourceBar: 0, label: "1", x0: 0, x1: 0.5, columns: [] },
    { index: 1, sourceBar: 1, label: "2", x0: 0.5, x1: 1, columns: [] },
  ];
  const plain = { bars, glyphs: [] };
  const wide = 2000;

  it("needs nothing over the staff or under it where the bars hold only fret numbers", () => {
    expect(ribbonNeeds(plain, wide)).toEqual({ marks: false, light: false, crowded: false, spans: false });
  });

  it("sees a bend as a mark over the notes, a slur as a light one, palm muting as a mark under the staff", () => {
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "bend", string: 2, x: 0.25, text: "full" }] }, wide)).toMatchObject({ marks: true, light: false, spans: false });
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "slur", string: 2, x: 0.2, x2: 0.3 }] }, wide)).toMatchObject({ marks: false, light: true });
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "palm-mute", x: 0.1, x2: 0.2 }] }, wide)).toMatchObject({ spans: true });
  });

  it("finds the bar numbers crowded only where a mark stands on both sides of a bar line", () => {
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "bend", string: 2, x: 0.25 }] }, wide).crowded).toBe(false);
    // A bend right of the bar line: the number steps to the left of it, and the shared row is kept.
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "bend", string: 2, x: 0.5 }] }, wide).crowded).toBe(false);
    // A bend that runs across the bar line: both sides have a mark.
    expect(ribbonNeeds({ bars, glyphs: [{ kind: "bend", string: 2, x: 0.48, x2: 0.5 }] }, wide).crowded).toBe(true);
  });

  it("puts a bar number on the other side of its bar line from a mark beside it, in the shared row, and their boxes do not overlap", () => {
    // A hammer-on on the first line, its label (H) just right of the second bar line.
    const slur = { kind: "slur" as const, string: 1, x: 0.5, x2: 0.5 + 40 / wide, text: "H" };
    const x0 = 0.5;
    expect(numberSide(x0, [slur], wide)).toBe("left");
    expect(ribbonNeeds({ bars, glyphs: [slur] }, wide).crowded).toBe(false);
    expect(trimmedHeight(6, ribbonTrim(ribbonNeeds({ bars, glyphs: [slur] }, wide)))).toBe(159);
    const number = numberBoxes(x0, wide).left;
    const mid = ((slur.x + slur.x2) / 2) * wide;
    // The label's box (16 px wide) and the number's box (up to two figures) share no pixel across.
    expect(number[1]).toBeLessThanOrEqual(mid - 8);
  });

  it("keeps the number on the right where nothing is there, and never leaves the drawing on the left (the first bar)", () => {
    expect(numberSide(0.5, [{ kind: "slur", string: 1, x: 0.7, x2: 0.8 }], wide)).toBe("right");
    // The first bar's line is left of the drawing: a mark right of it cannot send its number there.
    expect(numberSide(0, [{ kind: "slur", string: 1, x: 0.005, x2: 0.01 }], wide)).toBeNull();
    // A slur on another line is not in the row of the numbers.
    expect(numberSide(0.5, [{ kind: "slur", string: 3, x: 0.5, x2: 0.52 }], wide)).toBe("right");
  });

  it("keeps a left bar number off the last two-figure fret numbers of the bar before it", () => {
    const fret = (x: number, text: string, string = 1): RibbonColumn => ({ tick: 0, x, frets: [{ string: string as StringNumber, text, eventId: "e" as FretEventId }] });
    // Sixteenths of a dense bar: the last, at 14 px before the bar line (the line is 18 px before the next downbeat), has two figures.
    const line = 0.5 - 18 / wide;
    const dense = [
      { index: 0, sourceBar: 0, label: "1", x0: 0, x1: 0.5, columns: [fret(line - 46 / wide, "10"), fret(line - 14 / wide, "12")] },
      { index: 1, sourceBar: 1, label: "2", x0: 0.5, x1: 1, columns: [fret(0.5, "7")] },
    ];
    const bend = { kind: "bend" as const, string: 2, x: 0.5, text: "full" };
    // Without the figures of the bar before, the number would step left of the line; with them it has no side: its row is its own.
    expect(numberSide(0.5, [bend], wide)).toBe("left");
    expect(numberSide(0.5, [bend], wide, dense)).toBeNull();
    expect(ribbonNeeds({ bars: dense, glyphs: [bend] }, wide).crowded).toBe(true);
    // A figure on another line is lower than the row of the numbers: it does not count.
    const lower = dense.map((b) => ({ ...b, columns: b.columns.map((c) => fret(c.x, "12", 3)) }));
    expect(numberSide(0.5, [bend], wide, lower)).toBe("left");
    // Notes far from the line leave the left side free.
    const sparse = [{ ...dense[0]!, columns: [fret(0.2, "12")] }, dense[1]!];
    expect(numberSide(0.5, [bend], wide, sparse)).toBe("left");
  });

  it("is shorter than the whole tab with no marks: the bar numbers stand over the staff and the foot goes", () => {
    const trim = ribbonTrim(NO_NEEDS);
    expect(trim).toEqual({ lift: 29, top: 28, bottom: 20 });
    expect(trimmedHeight(6, trim)).toBe(155);
    expect(ribbonHeight(6)).toBe(203);
  });

  it("puts the bar numbers on the row of the marks where they never meet one, and leaves the row of the marks whole", () => {
    const trim = ribbonTrim({ marks: true, light: false, crowded: false, spans: false });
    expect(trim).toEqual({ lift: 23, top: 24, bottom: 20 });
    expect(trimmedHeight(6, trim)).toBe(159);
  });

  it("keeps both rows where a mark is near a bar number, and the foot where something is written under the staff", () => {
    expect(trimmedHeight(6, ribbonTrim({ marks: true, light: false, crowded: true, spans: false }))).toBe(183);
    expect(trimmedHeight(6, ribbonTrim({ marks: false, light: false, crowded: false, spans: true }))).toBe(171);
  });

  it("never cuts into the staff or its digits: the trimmed tab keeps the first line's digits and the last line's, whole", () => {
    for (const needs of [NO_NEEDS, { marks: true, light: true, crowded: false, spans: true }, { marks: true, light: false, crowded: true, spans: false }]) {
      const trim = ribbonTrim(needs);
      // The first line's digits start 10 above it, the last line's end 11 under it.
      expect(trim.top).toBeLessThanOrEqual(66 - 10 - 2);
      expect(ribbonHeight(6) - trim.bottom).toBeGreaterThanOrEqual(171 + 11);
    }
  });

  it("combines what two views need, and tells one set from another", () => {
    const a = { marks: true, light: false, crowded: false, spans: false };
    const b = { marks: false, light: false, crowded: true, spans: true };
    expect(both(a, b)).toEqual({ marks: true, light: false, crowded: true, spans: true });
    expect(sameNeeds(a, a)).toBe(true);
    expect(sameNeeds(a, b)).toBe(false);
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

  it("a tap to one side of the playhead always goes that way, and on it takes the nearest", () => {
    // Stops at quarters of the page: the one stood on is at 0.5.
    const four = [0, 0.25, 0.5, 0.75, 1].map((x, i) => ({ tick: i * BAR, x, bar: i + 1, note: null }));
    const tap = (x: number, here = 0.5): number | undefined => tapStop(four, x, here, 0.05)?.x;
    expect(tap(0.4)).toBe(0.25);
    expect(tap(0.44)).toBe(0.25);
    expect(tap(0.6)).toBe(0.75);
    expect(tap(0.02)).toBe(0);
    expect(tap(0.47)).toBe(0.5);
    expect(tap(0.53)).toBe(0.5);
    // Within a rounding of the playhead a stop is the one stood on.
    expect(tap(0.4, 0.5 + 1e-9)).toBe(0.25);
    expect(tap(0.6, 0.5 - 1e-9)).toBe(0.75);
    // Between stops, during playback, the one just passed is earlier.
    expect(tap(0.5, 0.57)).toBe(0.5);
    // Nothing on that side.
    expect(tap(-0.2, 0)).toBeUndefined();
    expect(tap(1.2, 1)).toBeUndefined();
  });

  it("goes back past an empty bar whose line is off the page", () => {
    // Playing from the line at 0.5; the bar before is empty, its line at 0.1, and the page shows only from 0.4.
    const gap = [0.1, 0.5, 0.6].map((x, i) => ({ tick: i * BAR, x, bar: i + 1, note: null }));
    expect(nearestStop(gap, 0.41)?.x).toBe(0.5);
    expect(tapStop(gap, 0.41, 0.5, 0.02)?.x).toBe(0.1);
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

describe("the ends of a loop, on the tab and on the song map", () => {
  const loop = { fromBar: 3, toBar: 6 };

  it("cannot pass each other or leave the piece: a loop holds a bar at the least", () => {
    expect(movedEnd("start", loop, 9, 12)).toEqual({ fromBar: 6, toBar: 6 });
    expect(movedEnd("end", loop, 1, 12)).toEqual({ fromBar: 3, toBar: 3 });
    expect(movedEnd("start", loop, -4, 12)).toEqual({ fromBar: 1, toBar: 6 });
    expect(movedEnd("end", loop, 99, 12)).toEqual({ fromBar: 3, toBar: 12 });
    expect(endRange("start", loop, 12)).toEqual({ min: 1, max: 6 });
    expect(endRange("end", loop, 12)).toEqual({ min: 3, max: 12 });
  });

  it("move by the keys of a slider and are said in words", () => {
    const keys = ["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "PageDown", "PageUp", "Home", "End"];
    expect(keys.map((k) => keyedEnd("end", loop, k, 12)?.toBar)).toEqual([5, 5, 7, 7, 3, 10, 3, 12]);
    expect(keys.map((k) => keyedEnd("start", loop, k, 12)?.fromBar)).toEqual([2, 2, 4, 4, 1, 6, 1, 6]);
    expect(keyedEnd("end", loop, "l", 12)).toBeUndefined();
    expect([endValue("start", loop), endValue("end", loop)]).toEqual(["start of bar 3", "end of bar 6"]);
  });

  it("dragged to a side of the tab, go to the first bar line beyond what is in sight there", () => {
    // Four bars of 500 px each; 700 px of ribbon with the page's left end at -300: the lines in sight are those at 500 and 1000 on the page (less the lead).
    const view = { page: -300, wide: 2000, width: 700 } as const;
    const right = { ...view, side: 1, at: 2 } as const;
    // The pointer at the right edge, over 0.45 of the page: the nearest line that closes a bar is that of bar 2, in sight. The next one out closes bar 3.
    expect(draggedBarLine(vm.bars, 0.45, "end")).toBe(2);
    expect(draggedBarLine(vm.bars, 0.45, "end", right)).toBe(3);
    // Pointer further out than that, or an end that already stood further on: not pulled back.
    expect(draggedBarLine(vm.bars, 1, "end", right)).toBe(4);
    expect(draggedBarLine(vm.bars, 0.45, "end", { ...right, at: 4 })).toBe(4);
    // Leftward, the start: the line that opens bar 1 is the first one off the left.
    expect(draggedBarLine(vm.bars, 0.3, "start", { ...view, side: -1, at: 2 })).toBe(1);
    // Nothing beyond in the window of bars: the nearest line, as anywhere else.
    expect(draggedBarLine(vm.bars, 0.9, "end", { page: 0, wide: 600, width: 700, side: 1, at: 2 })).toBe(4);
  });
});
