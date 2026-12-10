import type { ChordDiagramVM, RibbonBar, RibbonFret, RibbonGlyph, StrumSlotVM } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import {
  chordDotDescription,
  fretDescription,
  glyphDescription,
  glyphText,
  loopDescription,
  slotDescription,
} from "../../src/reference/glyphs";

const glyph = (g: Partial<RibbonGlyph> & Pick<RibbonGlyph, "kind">): RibbonGlyph => ({ x: 0.5, ...g });

describe("glyphText", () => {
  it("shows the bend amount the view-model carries", () => {
    expect(glyphText(glyph({ kind: "bend", string: 3, text: "full" }))).toBe("full");
    expect(glyphText(glyph({ kind: "bend", string: 3, text: "1/2" }))).toBe("1/2");
    expect(glyphText(glyph({ kind: "bend", string: 3, text: "1 1/2" }))).toBe("1 1/2");
  });

  it("is empty for a bend without an amount", () => {
    expect(glyphText(glyph({ kind: "bend", string: 3 }))).toBe("");
  });

  it("labels the span and point glyphs", () => {
    expect(glyphText(glyph({ kind: "palm-mute", x2: 0.8 }))).toBe("P.M.");
    expect(glyphText(glyph({ kind: "let-ring", x2: 0.8 }))).toBe("let ring");
    expect(glyphText(glyph({ kind: "tap", string: 1 }))).toBe("T");
    expect(glyphText(glyph({ kind: "release", string: 1 }))).toBe("rel");
    expect(glyphText(glyph({ kind: "slur", string: 2, x2: 0.7, text: "H" }))).toBe("H");
    expect(glyphText(glyph({ kind: "slur", string: 2, x2: 0.7, text: "P" }))).toBe("P");
    expect(glyphText(glyph({ kind: "slide", string: 2, x2: 0.7, text: "/" }))).toBe("/");
  });

  it("leaves icon-only glyphs without text", () => {
    for (const kind of ["vibrato", "harmonic", "dead", "ghost"] as const) {
      expect(glyphText(glyph({ kind, string: 2 })), kind).toBe("");
    }
  });
});

describe("glyphDescription", () => {
  it("speaks the glyph, its amount and its string", () => {
    expect(glyphDescription(glyph({ kind: "bend", string: 3, text: "full" }))).toBe("bend full on string 3");
    expect(glyphDescription(glyph({ kind: "release", string: 3 }))).toBe("release on string 3");
    expect(glyphDescription(glyph({ kind: "palm-mute", x2: 0.8 }))).toBe("palm mute");
    expect(glyphDescription(glyph({ kind: "let-ring", x2: 0.8 }))).toBe("let ring");
    expect(glyphDescription(glyph({ kind: "dead", string: 5 }))).toBe("dead note on string 5");
    expect(glyphDescription(glyph({ kind: "ghost", string: 5 }))).toBe("ghost note on string 5");
  });

  it("names hammer-ons, pull-offs and slide directions", () => {
    expect(glyphDescription(glyph({ kind: "slur", string: 2, x2: 0.7, text: "H" }))).toBe("hammer-on on string 2");
    expect(glyphDescription(glyph({ kind: "slur", string: 2, x2: 0.7, text: "P" }))).toBe("pull-off on string 2");
    expect(glyphDescription(glyph({ kind: "slide", string: 2, x2: 0.7, text: "/" }))).toBe("slide up on string 2");
    expect(glyphDescription(glyph({ kind: "slide", string: 2, x2: 0.7, text: "\\" }))).toBe("slide down on string 2");
  });
});

describe("slotDescription", () => {
  const slot = (s: Partial<StrumSlotVM>): StrumSlotVM => ({
    index: 0,
    dir: "down",
    contact: true,
    accent: false,
    mute: "none",
    strike: "full",
    countLabel: "1",
    ...s,
  });

  it("describes a plain down strum", () => {
    expect(slotDescription(slot({}), false)).toBe("slot 1, count 1, down strum");
  });

  it("adds accent, mute and current", () => {
    expect(slotDescription(slot({ index: 2, accent: true, countLabel: "2" }), false)).toBe(
      "slot 3, count 2, down strum, accent",
    );
    expect(slotDescription(slot({ index: 3, dir: "up", mute: "chuck", strike: "chuck", countLabel: "+" }), false)).toBe(
      "slot 4, count +, up strum, chuck mute",
    );
    expect(slotDescription(slot({ mute: "palm", strike: "palm" }), true)).toBe(
      "slot 1, count 1, down strum, palm mute, current",
    );
  });

  it("calls a swing without contact an air swing", () => {
    expect(slotDescription(slot({ contact: false, strike: "none", dir: "up" }), false)).toBe(
      "slot 1, count 1, up air swing",
    );
  });

  it("names a light strum", () => {
    expect(slotDescription(slot({ index: 1, dir: "up", strike: "light", countLabel: "+" }), false)).toBe(
      "slot 2, count +, light up strum",
    );
  });

  it("omits an empty count label", () => {
    expect(slotDescription(slot({ countLabel: "" }), false)).toBe("slot 1, down strum");
  });
});

describe("chordDotDescription", () => {
  const dot = (d: Partial<ChordDiagramVM["dots"][number]>): ChordDiagramVM["dots"][number] => ({
    string: 2,
    row: 1,
    role: "third",
    isRoot: false,
    ...d,
  });

  it("names string, row, role and finger", () => {
    expect(chordDotDescription(dot({ finger: 1 }))).toBe("string 2, row 1, third, finger 1");
    expect(chordDotDescription(dot({ string: 5, row: 3, role: "root", isRoot: true, finger: 3 }))).toBe(
      "string 5, row 3, root, finger 3",
    );
  });

  it("leaves the finger out when there is none", () => {
    expect(chordDotDescription(dot({}))).toBe("string 2, row 1, third");
  });
});

describe("fretDescription", () => {
  const fret = (text: string, string = 3): RibbonFret => ({ string, text, eventId: "e1" as RibbonFret["eventId"] });

  it("names the string and the fret", () => {
    expect(fretDescription(fret("5"))).toBe("string 3, fret 5");
    expect(fretDescription(fret("12", 1))).toBe("string 1, fret 12");
  });

  it("says ghost note for a parenthesised fret and dead note for x", () => {
    expect(fretDescription(fret("(7)", 2))).toBe("string 2, fret 7, ghost note");
    expect(fretDescription(fret("x", 4))).toBe("string 4, dead note");
  });
});

describe("loopDescription", () => {
  const bar = (index: number, x0: number, x1: number): RibbonBar => ({
    index,
    sourceBar: index,
    label: String(index + 1),
    x0,
    x1,
    columns: [],
  });
  const bars = [bar(0, 0, 0.25), bar(1, 0.25, 0.5), bar(2, 0.5, 0.75), bar(3, 0.75, 1)];

  it("names the first and last bar the loop covers", () => {
    expect(loopDescription({ x1: 0.25, x2: 0.75 }, bars)).toBe("loop from bar 2 to bar 3");
    expect(loopDescription({ x1: 0.3, x2: 1 }, bars)).toBe("loop from bar 2 to bar 4");
  });

  it("names a loop inside one bar", () => {
    expect(loopDescription({ x1: 0.3, x2: 0.4 }, bars)).toBe("loop in bar 2");
  });

  it("falls back to a plain name when no bar is known", () => {
    expect(loopDescription({ x1: 0.3, x2: 0.4 }, [])).toBe("loop");
  });
});
