import { describe, expect, test } from "vitest";
import type { RibbonWindow, TabRibbonVM } from "@gt/contracts";
import { tabRibbonVM } from "../src/index.js";
import { EPS, prepare } from "./helpers.js";

function whole(name: string, tick = 0): TabRibbonVM {
  const p = prepare(name);
  return tabRibbonVM(p.timeline, { startTick: 0, endTick: p.timeline.endTick, tick });
}

describe("tabRibbonVM", () => {
  test("VM-6 places a bend glyph with the text 'full' on the bend-full fixture", () => {
    const bends = whole("bend-full").glyphs.filter((g) => g.kind === "bend");
    expect(bends).toHaveLength(1);
    expect(bends[0]?.text).toBe("full");
    expect(bends[0]?.string).toBe(3);
  });

  test("VM-6 places a bend glyph with the text '1/2' on bend-half", () => {
    const bends = whole("bend-half").glyphs.filter((g) => g.kind === "bend");
    expect(bends).toHaveLength(1);
    expect(bends[0]?.text).toBe("1/2");
  });

  test("VM-6 a bend that comes back down also gets a release glyph", () => {
    const kinds = whole("bend-release").glyphs.map((g) => g.kind);
    expect(kinds).toContain("bend");
    expect(kinds).toContain("release");
  });

  test("VM-7 ribbon columns are proportional to ticks inside a bar", () => {
    const p = prepare("blues-12bar-bm");
    const end = p.timeline.bars[3]?.endTick as number;
    const vm = tabRibbonVM(p.timeline, { startTick: 0, endTick: end, tick: 0 });
    expect(vm.lines).toBe(6);
    expect(vm.bars).toHaveLength(4);
    let columns = 0;
    for (const bar of vm.bars) {
      const span = p.timeline.bars[bar.index];
      expect(span).toBeDefined();
      if (span === undefined) continue;
      expect(bar.x0).toBeCloseTo(span.startTick / end, 9);
      expect(bar.x1).toBeCloseTo(span.endTick / end, 9);
      for (const c of bar.columns) {
        columns++;
        const within = (c.tick - span.startTick) / (span.endTick - span.startTick);
        expect(Math.abs((c.x - bar.x0) / (bar.x1 - bar.x0) - within)).toBeLessThan(EPS);
        expect(c.frets.length).toBeGreaterThan(0);
      }
      const xs = bar.columns.map((c) => c.x);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    }
    expect(columns).toBeGreaterThan(8);
  });

  test("VM-7 the playhead x is monotonic in tick", () => {
    const p = prepare("blues-12bar-bm");
    const end = p.timeline.endTick;
    let last = -Infinity;
    for (let i = 0; i <= 60; i++) {
      const tick = Math.round((end * i) / 60);
      const x = tabRibbonVM(p.timeline, { startTick: 0, endTick: end, tick }).playheadX;
      expect(x).toBeGreaterThanOrEqual(last);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      last = x;
    }
    expect(last).toBeCloseTo(1, 9);
    // Outside the window the playhead stays on the edge instead of running away.
    const window: RibbonWindow = { startTick: 3840, endTick: 7680, tick: 0 };
    expect(tabRibbonVM(p.timeline, window).playheadX).toBe(0);
    expect(tabRibbonVM(p.timeline, { ...window, tick: 99999 }).playheadX).toBe(1);
  });

  test("fret numbers are printed as ghosts, dead notes and plain numbers", () => {
    const text = (name: string): string[] =>
      whole(name).bars.flatMap((b) => b.columns.flatMap((c) => c.frets.map((f) => f.text)));
    expect(text("ghost-note").some((t) => /^\(\d+\)$/.test(t))).toBe(true);
    expect(text("dead-note")).toContain("x");
    expect(text("bend-full")).toContain("9");
  });

  test("technique glyphs: vibrato, slur, slide, palm mute, let ring, harmonic and tap", () => {
    const kinds = (name: string): Set<string> => new Set(whole(name).glyphs.map((g) => g.kind));
    expect(kinds("vibrato").has("vibrato")).toBe(true);
    expect(kinds("hammer-pull").has("slur")).toBe(true);
    expect(kinds("slide-legato").has("slide")).toBe(true);
    expect(kinds("palm-mute").has("palm-mute")).toBe(true);
    expect(kinds("let-ring").has("let-ring")).toBe(true);
    expect(kinds("natural-harmonic").has("harmonic")).toBe(true);
    expect(kinds("tap").has("tap")).toBe(true);
    expect(kinds("dead-note").has("dead")).toBe(true);
    expect(kinds("ghost-note").has("ghost")).toBe(true);
    for (const g of whole("palm-mute").glyphs.filter((x) => x.kind === "palm-mute")) {
      expect(g.x2).toBeGreaterThan(g.x);
    }
  });

  test("the loop span is shown when a loop overlaps the window", () => {
    const p = prepare("blues-12bar-bm");
    const end = p.timeline.endTick;
    const win = { startTick: 0, endTick: end, tick: 0 };
    expect(tabRibbonVM(p.timeline, win).loop).toBeNull();
    const looped = tabRibbonVM(p.timeline, win, { a: 3840, b: 7680 });
    expect(looped.loop?.x1).toBeCloseTo(3840 / end, 9);
    expect(looped.loop?.x2).toBeCloseTo(7680 / end, 9);
  });

  test("bars carry a display label, with the source bar when a repeat makes them differ", () => {
    const p = prepare("repeat-endings");
    const vm = tabRibbonVM(p.timeline, { startTick: 0, endTick: p.timeline.endTick, tick: 0 });
    expect(vm.bars[0]?.label).toBe("1");
    expect(vm.bars.some((b) => b.label.includes("("))).toBe(true);
  });
});
