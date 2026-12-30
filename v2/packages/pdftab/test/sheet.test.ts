import { describe, expect, it } from "vitest";
import { makeGlyph, type Glyph, type PageData } from "../src/page";
import { readSheet } from "../src/sheet";

const CELL = 6;

/** A page typed in a font of even width; `null` is an empty line. The rows are handed over last first: their order in the file says nothing. */
function page(lines: readonly (string | null)[]): PageData {
  const rows = lines.map((line, r) =>
    [...(line ?? "")].flatMap((c, i): Glyph[] => (c === " " ? [] : [makeGlyph(c, "Mono", 10, i * CELL, r * 14, (i + 1) * CELL, r * 14 + 10, r)])),
  );
  return { number: 1, width: 595, height: 842, chars: rows.reverse().flat(), drawn: { hs: [], vs: [], beams: [], curves: [], diag: [] }, images: 0, text: "" };
}

const SONG = [
  "Paper Boats Chords",
  "Capo: 2nd fret",
  null,
  "[Chords]",
  "G  320003",
  null,
  "[Intro]",
  "G5  D/F#  x2",
  null,
  "[Verse 1]",
  "G            Dsus",
  "Paper boats are sailing",
  "       Cadd9          G",
  "down a gutter",
  "Nobody waves",
  "[Chorus]",
  "Em(hold)  C",
  "Row, little boat",
  "D|-----0---2---3-----|",
  "[Verse 2]",
  "Am I the captain now",
  "[Chorus]",
];

describe("a chord sheet", () => {
  const sheet = readSheet([page(SONG)], "The Example Band - Paper Boats - chords");

  it("has its names from the file, and the capo from the page", () => {
    expect(sheet).toMatchObject({ title: "Paper Boats", artist: "The Example Band", capo: 2 });
  });

  it("puts each chord on the word it stands over", () => {
    expect(sheet?.sections[1]?.lines).toEqual([
      { words: "Paper boats are sailing", chords: [{ name: "G", at: 0 }, { name: "Dsus", at: 13 }] },
      { words: "down a gutter", chords: [{ name: "Cadd9", at: 7 }, { name: "G", at: 13 }] },
      { words: "Nobody waves", chords: [] },
    ]);
  });

  it("leaves out the list of chords and the tab, and writes a part out again where only its name stands", () => {
    expect(sheet?.sections.map((s) => s.name)).toEqual(["Intro", "Verse 1", "Chorus", "Verse 2", "Chorus"]);
    expect(sheet?.sections[0]?.lines).toEqual([{ words: "", chords: [{ name: "G5", at: 0 }, { name: "D/F#", at: 0 }] }]);
    expect(sheet?.sections[2]?.lines).toEqual([{ words: "Row, little boat", chords: [{ name: "Em", at: 0 }, { name: "C", at: 10 }] }]);
    expect(sheet?.sections[4]?.lines).toEqual(sheet?.sections[2]?.lines);
    expect(sheet?.sections[3]?.lines).toEqual([{ words: "Am I the captain now", chords: [] }]);
  });

  it("leaves out what a web page prints around the song", () => {
    const song = page(["[Verse 1]", "G            Dsus", "Paper boats are sailing", "       Cadd9          G", "down a gutter", "Em    C", "Row, little boat", "[Outro]", "G"]);
    // A font whose letters differ in width: beside the song, and under its end.
    const around = (text: string, x: number, y: number): Glyph[] => [...text].map((c, i) => makeGlyph(c, "Site", 10, x + i * 6, y, x + i * 6 + (c === "i" ? 2 : 5), y + 10, 99));
    const chars = [...song.chars, ...around("Rate this", 200, 28), ...around("Other songs you might like", 200, 60), ...around("Am I right in this part", 0, 200)];
    expect(readSheet([{ ...song, chars }], "x")).toEqual(readSheet([song], "x"));
  });

  it("is not made of a page of prose", () => {
    expect(readSheet([page(["A boat", "Dear all", "Come and see it", "Bring a friend"])], "Letter")).toBeNull();
  });
});
