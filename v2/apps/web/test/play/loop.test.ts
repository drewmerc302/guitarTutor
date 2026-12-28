import { describe, expect, it } from "vitest";
import { LENGTHS, loopOfLength, loopWords, readLoop } from "../../src/screens/play/LoopField";
import { barOfEnd, endLabelPlace, mapEnds } from "../../src/screens/play/SongMap";

describe("the loop panel's boxes and lengths", () => {
  it("takes two whole bars of the piece, the second not below the first", () => {
    expect(readLoop("2", "5", 135)).toEqual({ fromBar: 2, toBar: 5 });
    expect(readLoop(" 135 ", "135", 135)).toEqual({ fromBar: 135, toBar: 135 });
  });

  it("says what is wrong, and with which box", () => {
    const type = "Type a bar from 1 to 135";
    for (const text of ["", "0", "136", "2.5", "-3", "abc"]) {
      expect(readLoop(text, "5", 135), text).toEqual({ wrong: "from", says: type });
      expect(readLoop("2", text, 135), text).toEqual({ wrong: "to", says: type });
    }
    expect(readLoop("8", "7", 135)).toEqual({ wrong: "to", says: "The last bar cannot come before the first" });
  });

  it("counts 1, 2, 4 and 8 bars from a bar, stopping at the last", () => {
    expect(LENGTHS.map((n) => loopOfLength(55, n, 135).toBar)).toEqual([55, 56, 58, 62]);
    expect(LENGTHS.map((n) => loopOfLength(133, n, 135).toBar)).toEqual([133, 134, 135, 135]);
  });

  it("says which bars are looped", () => {
    expect([loopWords(null), loopWords({ fromBar: 55, toBar: 55 }), loopWords({ fromBar: 55, toBar: 62 })]).toEqual(["off", "bar 55", "bars 55 to 62"]);
  });
});

describe("the ends of a loop on the song map", () => {
  // 60 bars over 1200 px: 20 px a bar; targets 24 px, letters 20 px.
  const at = (fromBar: number, toBar: number) => mapEnds({ fromBar, toBar }, 20, 1200, 24, 20);

  it("stand on the outer edges of the loop", () => {
    const { start, end } = at(31, 38);
    expect(start).toEqual({ left: 600, badge: 0 });
    // Bar 38 ends at 760: the letter's right edge is there.
    expect(end.left + end.badge + 20).toBe(760);
  });

  it("stand side by side on a short loop, also at the ends of the song, never over each other", () => {
    for (const bar of [1, 31, 60]) {
      const { start, end } = at(bar, bar);
      expect(end.left - start.left, String(bar)).toBeGreaterThanOrEqual(24);
      expect(start.left).toBeGreaterThanOrEqual(0);
      expect(end.left + 24).toBeLessThanOrEqual(1200);
    }
  });

  it("go to the bar line nearest to the edge they hold, and to the song's ends off the strip", () => {
    // The end of a loop to bar 38 (edge 760) held 10 px inside it.
    expect(barOfEnd("end", 750, 10, 1200, 60)).toBe(38);
    expect(barOfEnd("end", 850, 10, 1200, 60)).toBe(43);
    expect(barOfEnd("start", 605, -5, 1200, 60)).toBe(31);
    expect(barOfEnd("end", 1300, -16, 1200, 60)).toBe(60);
    expect(barOfEnd("start", -20, 8, 1200, 60)).toBe(1);
  });

  it("have the held one's label outside them, never over either", () => {
    expect(endLabelPlace("start", at(31, 38), 24, 60, 1200)).toEqual({ left: 600, before: true });
    expect(endLabelPlace("end", at(31, 38), 24, 60, 1200)).toEqual({ left: 760, before: false });
    // No room before A at bar 1: after B. A loop of the whole song: between them.
    expect(endLabelPlace("start", at(1, 8), 24, 60, 1200)).toEqual({ left: 160, before: false });
    expect(endLabelPlace("end", at(1, 60), 24, 60, 1200)).toEqual({ left: 24, before: false });
  });
});
