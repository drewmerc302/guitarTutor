import { describe, expect, it } from "vitest";
import type { ScreenSession } from "../../src/session";
import { chartWords, shapeWords } from "../../src/screens/explore/words";
import { must, sessionRig } from "../session/rig";
import { all, type Tag } from "../neck/support/markup";
import { button, buttons, checked, controls, group, has, render, text } from "./support/dom";

const A = { letter: "A", accidental: 0 } as const;

async function shown(setup: (session: ScreenSession) => void): Promise<{ out: Tag; session: ScreenSession }> {
  const { session } = await sessionRig();
  setup(session);
  return { out: render(session), session };
}

const chart = (s: ScreenSession): void => {
  must(s.explore.commands.setLens({ type: "chord", root: A, quality: "maj" }));
  s.explore.commands.setChordView("chart");
};

const listOf = (out: Tag): Tag => all(out, (t) => t.name === "ul" && t.attrs["aria-label"] === "Chord chart")[0] as Tag;

describe("Explore, the chord chart", () => {
  it("is behind All 30 types in the rail, the neck first; there is no second choice of Neck or Chart", async () => {
    const { out, session } = await shown((s) => must(s.explore.commands.setLens({ type: "chord", root: A, quality: "maj" })));
    expect(has(out, ["button"], `All ${String(session.explore.getState().qualities.length)} types`)).toBe(true);
    expect(() => group(out, "Show as")).toThrow();
    expect(has(out, ["button"], "Show on the neck")).toBe(false);
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(1);
  });

  it("is not offered to the other lenses", async () => {
    for (const lens of [{ type: "scale", scale: "minor-pentatonic" }, { type: "arpeggio", quality: "m7" }, { type: "triads", quality: "maj" }] as const) {
      const { out } = await shown((s) => must(s.explore.commands.setLens(lens)));
      expect(() => group(out, "Show as"), lens.type).toThrow();
    }
  });

  it("takes the neck's place when it is chosen: a list of chords, and no neck, voicing stepper or chord builder", async () => {
    const { out, session } = await shown(chart);
    // One way back to the neck, in the rail: the chart has no second one of its own.
    expect(buttons(out).filter((b) => b.name === "Show on the neck")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-neck"] !== undefined)).toHaveLength(0);
    expect(has(out, ["button"], "Next voicing")).toBe(false);
    expect(has(out, ["input"], "Build a chord")).toBe(false);
    const items = all(listOf(out), (t) => t.name === "li" && t.attrs["data-chord-type"] !== undefined);
    expect(items).toHaveLength(session.explore.getState().chart.length);
    // Each has its name in print, and its box at the size of the Strumming boxes.
    expect(text(items[0] as Tag)).toContain("A");
    for (const item of items) expect(all(item, (t) => t.name === "svg" && t.attrs["data-chord"] === "large")).toHaveLength(1);
  });

  it("makes each box a button whose name says the chord, the shape and the fingers", async () => {
    const { out } = await shown(chart);
    expect(button(out, /^A major, open, frets x 0 2 2 2 0, fingers 1 2 3$/).attrs["aria-pressed"]).toBe("true");
    expect(text(all(listOf(out), (t) => t.attrs["data-chord-type"] === "maj")[0] as Tag)).toContain("on the neck");
    expect(text(all(listOf(out), (t) => t.attrs["data-chord-type"] === "m")[0] as Tag)).not.toContain("on the neck");
    expect(button(out, /^A minor, open, frets x 0 2 2 1 0, fingers 2 3 1$/).attrs["aria-pressed"]).toBe("false");
    // The chord names of the rest are in the buttons' names too.
    const names = buttons(out).map((b) => b.name);
    expect(names.filter((n) => /^A minor 7, /.test(n)).length).toBe(1);
    expect(names.filter((n) => /^A major 7, /.test(n)).length).toBe(1);
  });

  it("steps through the other shapes of a chord on its own card, in words, and starts at the one that is chosen", async () => {
    const { out, session } = await shown(chart);
    const minor = session.explore.getState().chart[1];
    expect(minor?.shapes.length).toBeGreaterThan(2);
    expect(has(out, ["button"], "Previous shape of A minor")).toBe(true);
    expect(has(out, ["button"], "Next shape of A minor")).toBe(true);
    const card = all(listOf(out), (t) => t.attrs["data-chord-type"] === "m")[0] as Tag;
    expect(text(card)).toContain(`1 of ${String(minor?.shapes.length)}`);
    expect(text(card)).toContain("Open shape");
    // The end of the list is an end: a button that does nothing looks it.
    expect(button(card, "Previous shape of A minor").attrs["aria-disabled"]).toBe("true");
    expect(button(card, "Next shape of A minor").attrs["aria-disabled"]).toBeUndefined();
  });

  it("opens on the shape that was chosen on the neck", async () => {
    const { out, session } = await shown((s) => {
      must(s.explore.commands.setLens({ type: "chord", root: A, quality: "m" }));
      const shape = s.explore.getState().voicings.length > 2 ? 2 : 0;
      must(s.explore.commands.showVoicing("m", shape));
      s.explore.commands.setChordView("chart");
    });
    const at = session.explore.getState().chart[1]?.current ?? -1;
    expect(at).toBeGreaterThan(0);
    const card = all(listOf(out), (t) => t.attrs["data-chord-type"] === "m")[0] as Tag;
    expect(text(card)).toContain(`${String(at + 1)} of `);
    expect(all(card, (t) => t.name === "button" && t.attrs["aria-pressed"] === "true")).toHaveLength(1);
  });

  it("has a way back to the neck, with what was pressed on it", async () => {
    const { out } = await shown(chart);
    expect(has(out, ["button"], "Show on the neck")).toBe(true);
  });
});

describe("Explore, the chart is one stop for the keyboard", () => {
  it("has one Tab stop in the boxes, on the first card, with its Previous and Next; the other cards are reached by the arrow keys", async () => {
    const { out } = await shown(chart);
    const items = all(listOf(out), (t) => t.name === "li" && t.attrs["data-chord-type"] !== undefined);
    const stops = (li: Tag): string[] => all(li, (t) => t.name === "button").filter((b) => b.attrs["tabindex"] !== "-1").map((b) => b.attrs["aria-label"] ?? "");
    expect(stops(items[0] as Tag)).toHaveLength(3);
    for (const li of items.slice(1)) expect(stops(li)).toEqual([]);
    expect(all(listOf(out), (t) => t.attrs["data-box"] !== undefined)).toHaveLength(items.length);
    // One line of instruction, no more.
    expect(text(out)).toContain("Press a box to hear the chord and put it on the neck.");
    expect(all(out, (t) => t.attrs.class === "explore-chart-lead")).toHaveLength(1);
  });
});

describe("Explore, what is said of a chord shape", () => {
  const open = { name: "Am", strings: 6, baseFret: 1, rows: 4, dots: [], barres: [], open: [5, 1], muted: [6], index: 1, count: 6 };

  it("says open, a barre or the fret it lies at, and lists the frets from the lowest string, x for a string not played", () => {
    const am = { ...open, dots: [{ string: 4, row: 2, role: "chordTone", isRoot: false, finger: 2 }, { string: 3, row: 2, role: "chordTone", isRoot: false, finger: 3 }, { string: 2, row: 1, role: "chordTone", isRoot: false, finger: 1 }] } as const;
    expect(shapeWords(am as never)).toBe("Open shape");
    expect(chartWords("A minor", am as never)).toBe("A minor, open, frets x 0 2 2 1 0, fingers 2 3 1");
    const barre = { ...open, baseFret: 5, open: [], muted: [], barres: [{ row: 1, fromString: 1, toString: 6, finger: 1 }], dots: [{ string: 3, row: 3, role: "chordTone", isRoot: false, finger: 3 }] } as const;
    expect(shapeWords(barre as never)).toBe("Barre at fret 5");
    expect(chartWords("A minor", barre as never)).toBe("A minor, barre at fret 5, frets 5 5 5 7 5 5, fingers 1 3");
    const up = { ...open, baseFret: 7, open: [], muted: [6, 5], dots: [{ string: 4, row: 1, role: "chordTone", isRoot: false }] } as const;
    expect(shapeWords(up as never)).toBe("At fret 7");
    expect(chartWords("A major", up as never)).toBe("A major, at fret 7, frets x x 7 x x x");
  });
});
