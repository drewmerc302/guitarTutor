import type { ChordDiagramVM, RibbonGlyphKind, StrumPattern, TabRibbonVM } from "@gt/contracts";
import { strumGridVM } from "@gt/viewmodels";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { color } from "../../src/design";
import { ChordDiagram, FingerLegend, NowNext, Sheet, StrumGrid, TabRibbon, Toast, type TabRibbonProps } from "../../src/parts";
import { barsWords } from "../../src/parts/words";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { ribbonOf, spanOf } from "./support/piece";

const draw = (node: ReactElement): Tag => parse(renderToStaticMarkup(node));
const noop = (): void => undefined;
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, role: string): (string | undefined)[] => all(tag, (t) => t.attrs.role === role).map((t) => t.attrs["aria-label"]);

const BAR = 3840;
const span = spanOf(0, 7);

function ribbon(props: Partial<TabRibbonProps> = {}, vm: TabRibbonVM = ribbonOf(span, 0)): Tag {
  return draw(createElement(TabRibbon, { ribbon: vm, span, width: 1180, onSeek: noop, onLoop: noop, reducedMotion: false, ...props }));
}

describe("TabRibbon", () => {
  it("draws every bar number and every fret number of the view-model", () => {
    const vm = ribbonOf(span, 0);
    const out = ribbon();
    expect(part(out, "bar-number").map(words)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(part(out, "fret")).toHaveLength(vm.bars.flatMap((b) => b.columns).flatMap((c) => c.frets).length);
    expect(part(out, "line")).toHaveLength(6);
  });

  it("draws every kind of glyph, as often as the view-model has it", () => {
    const vm = ribbonOf(span, 0);
    const kinds: RibbonGlyphKind[] = ["bend", "release", "vibrato", "slur", "slide", "palm-mute", "let-ring", "harmonic", "dead", "ghost", "tap"];
    const out = ribbon();
    for (const kind of kinds) {
      const expected = vm.glyphs.filter((g) => g.kind === kind).length;
      expect(expected, `${kind} in the piece`).toBeGreaterThan(0);
      expect(all(out, (t) => t.attrs["data-glyph"] === kind), kind).toHaveLength(expected);
    }
  });

  it("names techniques and frets in words", () => {
    const names = named(ribbon(), "img");
    for (const name of ["string 3, fret 9", "string 3, full bend", "string 2, hammer-on", "string 1, pull-off", "string 3, slide up", "string 1, fret 12, harmonic", "string 3, fret 9, ghost note", "string 5, dead note"]) {
      expect(names, name).toContain(name);
    }
    expect(names.every((n) => n !== undefined && n !== "")).toBe(true);
  });

  it("tells a held note from a ghost note, which are printed alike", () => {
    const held: TabRibbonVM = {
      lines: 6,
      bars: [{ index: 0, sourceBar: 0, label: "1", x0: 0, x1: 1, columns: [{ tick: 0, x: 0, frets: [{ string: 3, text: "(9)", eventId: "1/0" }] }] }],
      glyphs: [],
      playheadX: 0,
      loop: null,
    };
    const ghost: TabRibbonVM = { ...held, glyphs: [{ kind: "ghost", string: 3, x: 0 }] };
    expect(named(ribbon({}, held), "img")).toContain("string 3, fret 9, held");
    expect(named(ribbon({}, ghost), "img")).toContain("string 3, fret 9, ghost note");
  });

  it("has a position and two loop ends to reach from the keyboard", () => {
    const loop = { fromTick: BAR, toTick: 2 * BAR };
    const out = ribbon({ loop }, ribbonOf(span, 0, loop));
    const sliders = all(out, (t) => t.attrs.role === "slider");
    expect(sliders.map((s) => [s.attrs["aria-label"], s.attrs["aria-valuetext"], s.attrs.tabindex])).toEqual([
      ["Position", "bar 1", "0"],
      ["Loop start", "start of bar 2", "0"],
      ["Loop end", "end of bar 2", "0"],
    ]);
    for (const s of sliders) {
      const [min, now, max] = ["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((a) => Number(s.attrs[a])) as [number, number, number];
      expect(min).toBeLessThanOrEqual(now);
      expect(now).toBeLessThanOrEqual(max);
    }
  });

  it("draws a loop with a repeat sign at each end that is on the page", () => {
    const loop = { fromTick: BAR, toTick: 7 * BAR + 960 };
    const out = ribbon({ loop }, ribbonOf(span, 0, loop));
    expect(part(out, "loop")).toHaveLength(1);
    expect(part(out, "loop-start")).toHaveLength(1);
    expect(part(out, "loop-end")).toHaveLength(0);
    expect(part(ribbon(), "loop")).toHaveLength(0);
  });

  it("asks for no loop in Stage and for nothing at all in a preview", () => {
    const loop = { fromTick: BAR, toTick: 2 * BAR };
    const vm = ribbonOf(span, 0, loop);
    expect(named(ribbon({ form: "compact", loop }, vm), "slider")).toEqual(["Position"]);
    const still = ribbon({ form: "still", loop }, vm);
    expect(named(still, "slider")).toEqual([]);
    expect(part(still, "playhead")).toHaveLength(0);
    expect(part(still, "loop"), "but shows the one there is").toHaveLength(1);
  });

  it("draws a window without notes", () => {
    const empty: TabRibbonVM = { lines: 6, bars: [], glyphs: [], playheadX: 0, loop: null };
    expect(part(ribbon({}, empty), "line")).toHaveLength(6);
  });
});

const BARRE: ChordDiagramVM = {
  name: "Bm",
  strings: 6,
  baseFret: 2,
  rows: 4,
  dots: [
    { string: 5, row: 1, role: "root", isRoot: true, finger: 1 },
    { string: 4, row: 3, role: "fifth", isRoot: false, finger: 3 },
    { string: 3, row: 3, role: "root", isRoot: true, finger: 4 },
    { string: 2, row: 2, role: "third", isRoot: false, finger: 2 },
    { string: 1, row: 1, role: "fifth", isRoot: false, finger: 1 },
  ],
  barres: [{ row: 1, fromString: 1, toString: 5, finger: 1 }],
  open: [],
  muted: [6],
  index: 1,
  count: 3,
};
const OPEN: ChordDiagramVM = { ...BARRE, name: "Em", baseFret: 1, dots: [{ string: 5, row: 2, role: "fifth", isRoot: false, finger: 2 }], barres: [], open: [1, 2, 3, 6], muted: [], count: 1 };

describe("ChordDiagram", () => {
  const chord = (props: Partial<Parameters<typeof ChordDiagram>[0]> = {}): Tag => draw(createElement(ChordDiagram, { vm: BARRE, ...props }));
  const svg = (tag: Tag): Tag => tag.children[0] as Tag;

  it("says the whole shape in its name", () => {
    expect(svg(chord()).attrs["aria-label"]).toBe(
      "Bm chord, 1 of 3: string 6 not played; string 5 fret 2, index finger; string 4 fret 4, ring finger; string 3 fret 4, little finger; string 2 fret 3, middle finger; string 1 fret 2, index finger; barre at fret 2 over strings 5 to 1, index finger",
    );
    expect(svg(chord({ vm: OPEN })).attrs["aria-label"]).toContain("Em chord: string 6 open; string 5 fret 2, middle finger; string 3 open");
  });

  it("draws the barre, the dots with fingers, the muted string and the base fret", () => {
    const out = chord();
    expect(part(out, "barre")).toHaveLength(1);
    expect(part(out, "dot")).toHaveLength(5);
    expect(part(out, "finger").map(words)).toEqual(["1", "3", "4", "2", "1"]);
    expect(part(out, "muted")).toHaveLength(1);
    expect(part(out, "nut")).toHaveLength(0);
    expect(part(out, "base-fret").map(words)).toEqual(["2"]);
    expect(part(out, "count").map(words)).toEqual(["1 of 3"]);
  });

  it("draws a nut instead of a base fret at the first fret, and open strings", () => {
    const out = chord({ vm: OPEN });
    expect(part(out, "nut")).toHaveLength(1);
    expect(part(out, "base-fret")).toHaveLength(0);
    expect(part(out, "open")).toHaveLength(4);
    expect(part(out, "count"), "no count for the only one").toHaveLength(0);
  });

  it("has the lowest string on the left", () => {
    const x = (string: number): number => Number(all(chord(), (t) => t.attrs["data-string"] === String(string))[0]?.children[0]?.attrs.cx);
    expect(x(5)).toBeLessThan(x(4));
    expect(x(4)).toBeLessThan(x(1));
  });

  it("is larger when asked, and leaves name and count out when bare but not out of its accessible name", () => {
    expect(Number(svg(chord({ size: "large" })).attrs.height)).toBeGreaterThan(1.5 * Number(svg(chord()).attrs.height) - 20);
    const bare = chord({ bare: true });
    expect([...part(bare, "name"), ...part(bare, "count")]).toHaveLength(0);
    expect(svg(bare).attrs["aria-label"]).toContain("Bm chord, 1 of 3");
  });

  it("prints chord tones in ink only in Play, and roots solid in both", () => {
    const fills = (mode: "explore" | "play"): (string | undefined)[] => part(chord({ mode }), "dot").map((d) => d.children[0]?.attrs.fill);
    expect(fills("explore")).toEqual([color.ink, color.yellow, color.ink, color.yellow, color.yellow]);
    expect(fills("play")).toEqual([color.ink, color.paper, color.ink, color.paper, color.paper]);
  });
});

describe("StrumGrid", () => {
  const PATTERN: StrumPattern = { meter: [4, 4], slotsPerBeat: 2, swing: 50, bars: ["DxbUpd.U"], accents: [0], tripletHand: "alternate" };
  const grid = (tick: number | null, width?: number): Tag => draw(createElement(StrumGrid, { vm: strumGridVM(PATTERN, tick), ...(width === undefined ? {} : { width }) }));

  it("has a slot for each stroke of the hand, struck or not", () => {
    const out = grid(null);
    expect(part(out, "slot")).toHaveLength(8);
    expect(part(out, "strum").length + part(out, "air").length).toBe(8);
    expect(part(out, "air")).toHaveLength(1);
    expect(part(out, "accent")).toHaveLength(1);
    expect(part(out, "chuck")).toHaveLength(1);
    expect(part(out, "count").map(words)).toEqual(["1", "+", "2", "+", "3", "+", "4", "+"]);
  });

  it("prints a word under each strum that is not a plain one, and names every slot", () => {
    const out = grid(null);
    expect(part(out, "word").map(words)).toEqual(["chuck", "bass", "palm", "light"]);
    const names = part(out, "slot").map((s) => s.attrs["aria-label"]);
    expect(names[0]).toBe("beat 1, down strum, accent");
    expect(names[1]).toMatch(/^beat 1 and, up strum, chuck$/);
    expect(names[2]).toBe("beat 2, down strum, bass strings");
    expect(names[4]).toBe("beat 3, down strum, palm muted");
    expect(names[6]).toBe("beat 4, down, missing the strings");
  });

  it("marks one current slot, or none before playing", () => {
    const current = (tick: number | null): number[] =>
      part(grid(tick), "slot").flatMap((s, i) => (s.attrs["aria-current"] === "true" && part(s, "current").length === 1 ? [i] : []));
    expect(current(null)).toEqual([]);
    expect(current(960)).toEqual([2]);
    expect(current(1440)).toEqual([3]);
  });

  it("shares a given width, down to 44 px a slot", () => {
    const width = (px: number): number => Number(grid(null, px).children[0]?.attrs.width);
    expect(width(800)).toBeLessThanOrEqual(800);
    expect(width(800)).toBeGreaterThan(780);
    expect(width(100)).toBeGreaterThanOrEqual(8 * 44);
  });
});

describe("FingerLegend", () => {
  it("lists the four fingers with their numbers and inks", () => {
    const out = draw(createElement(FingerLegend));
    const rows = all(out, (t) => t.name === "li");
    expect(rows.map((r) => all(r, (t) => t.name === "circle")[0]?.attrs.fill)).toEqual([color.yellow, color.cyan, color.magenta, color.green]);
    expect(rows.map(words).map((t) => t.replace(/\d.*/, ""))).toEqual(["Index", "Middle", "Ring", "Little"]);
  });

  it("says when the fingering is only a suggestion", () => {
    expect(words(draw(createElement(FingerLegend, { suggested: true })))).toContain("Fingering: suggested");
    expect(words(draw(createElement(FingerLegend)))).not.toContain("suggested");
  });
});

describe("NowNext", () => {
  const vm = { now: { name: "Bm", diagram: BARRE }, next: { name: "Em", diagram: OPEN }, barsRemaining: 1.25 };

  it("shows both chords with their shapes, the current one large", () => {
    const out = draw(createElement(NowNext, { vm }));
    expect(named(out, "group")).toEqual(["Chord now", "Next chord"]);
    expect(all(out, (t) => t.attrs["data-chord"] !== undefined).map((t) => t.attrs["data-chord"])).toEqual(["large", "small"]);
    expect(words(out)).toContain("Next, in 2 bars");
  });

  it("never prints a fraction of a bar", () => {
    expect([0, 0.25, 1, 1.01, 2, 3.5].map(barsWords)).toEqual(["within a bar", "within a bar", "within a bar", "in 2 bars", "in 2 bars", "in 4 bars"]);
  });

  it("does without a diagram, a next chord or any chord", () => {
    const only = draw(createElement(NowNext, { vm: { now: { name: "Bm" }, next: null, barsRemaining: 0 } }));
    expect(named(only, "group")).toEqual(["Chord now"]);
    expect(renderToStaticMarkup(createElement(NowNext, { vm: { now: null, next: null, barsRemaining: 0 } }))).toBe("");
  });
});

describe("Toast", () => {
  it("is a polite live region that is there before it has anything to say", () => {
    const empty = draw(createElement(Toast, { message: null })).children[0];
    expect(empty?.attrs.role).toBe("status");
    expect(words(empty as Tag)).toBe("");
    expect(words(draw(createElement(Toast, { message: { id: 1, text: "95 bpm" } })))).toBe("95 bpm");
  });
});

describe("Sheet", () => {
  it("is a dialog named by its title, empty while it is closed", () => {
    const sheet = (open: boolean): Tag => draw(createElement(Sheet, { open, onClose: noop, title: "Tuning", children: "Capo" }));
    const dialog = sheet(true).children[0] as Tag;
    expect(dialog.name).toBe("dialog");
    const title = all(dialog, (t) => t.attrs.id === dialog.attrs["aria-labelledby"])[0];
    expect(title === undefined ? "" : words(title)).toBe("Tuning");
    expect(words(sheet(false))).toBe("");
  });
});
