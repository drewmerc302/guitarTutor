/** Typed tabs as they stand on real pages: no gap between systems, a page end inside one, lines too long for the page. */

import { describe, expect, it } from "vitest";
import { readText } from "../src/ascii";
import { convertPages } from "../src/convert";
import { namesIn } from "../src/names";
import { makeGlyph, type Glyph, type PageData } from "../src/page";

const EVEN = (): number => 6;
/** A font whose letters differ in width, as a word processor sets a tab in. */
const UNEVEN = (c: string): number => (c === "-" ? 3 : c === "|" ? 2.5 : 5.5);

function page(lines: readonly string[], width: (c: string) => number = EVEN, number = 1): PageData {
  const chars = lines.flatMap((line, r) => {
    let x = 40;
    return [...line].flatMap((c): Glyph[] => {
      const from = x;
      x += width(c);
      return c === " " ? [] : [makeGlyph(c, "Font", 10, from, 40 + r * 12, x, 50 + r * 12, r)];
    });
  });
  return { number, width: 595, height: 842, chars, drawn: { hs: [], vs: [], beams: [], curves: [], diag: [] }, images: 0, text: "" };
}

/** Every beat as "string/fret" of its notes. */
const played = (pages: PageData[]): string[] => readText(pages).bars.flatMap((b) => b.beats.map((beat) => beat.notes.map((n) => `${String(n.string)}/${String(n.fret)}`).join(" ")));

const ONE = ["e|--------0---|", "B|------1-----|", "G|----0-------|", "D|--2---------|", "A|3-----------|", "E|------------|"];
const TWO = ["e|--------3---|", "B|------3-----|", "G|----0-------|", "D|--0---------|", "A|2-----------|", "E|3-----------|"];
const ONE_PLAYED = ["5/3", "4/2", "3/0", "2/1", "1/0"];
const TWO_PLAYED = ["5/2 6/3", "4/0", "3/0", "2/3", "1/3"];

describe("the pace of a typed tab", () => {
  const paced = (text: string): string | undefined => {
    const read = convertPages([{ ...page([...ONE, ...TWO]), text }]);
    return read.ok ? /\\tempo (\d+)/.exec(read.alphaTex)?.[1] : undefined;
  };

  it("is the tempo the file says in words, and 80 where it says none", () => {
    expect(paced("Row Them Home")).toBe("80");
    expect(paced("Row Them Home  Tempo: 96")).toBe("96");
    expect(paced("played at about 132 bpm")).toBe("132");
    expect(paced("BPM = 104")).toBe("104");
    // Not a tempo: the year, a speed in percent, a number nobody plays at.
    expect(paced("tempo 2004")).toBe("80");
    expect(paced("tempo 75%")).toBe("80");
    expect(paced("999 bpm")).toBe("80");
  });
});

describe("a typed tab", () => {
  it("is read whole when its systems stand right under one another", () => {
    expect(played([page([...ONE, ...TWO, ...ONE])])).toEqual([...ONE_PLAYED, ...TWO_PLAYED, ...ONE_PLAYED]);
  });

  it("is read when a page ends inside a system", () => {
    expect(played([page([...ONE, ...TWO.slice(0, 2)]), page(TWO.slice(2), EVEN, 2)])).toEqual([...ONE_PLAYED, ...TWO_PLAYED]);
  });

  it("is read when its lines go on in six lines more", () => {
    const long = ONE.map((l, i) => l + (TWO[i] ?? "").slice(2));
    expect(played([page([...long.map((l) => l.slice(0, 18)), ...long.map((l) => l.slice(18))])])).toEqual([...ONE_PLAYED, ...TWO_PLAYED]);
  });

  it("keeps chords together in a font of uneven width, with strings tuned down", () => {
    const names = ["Eb", "Bb", "Gb", "Db", "Ab", "Eb"];
    const lines = ["-3----10-----|", "-3-----------|", "-0----9------|", "-0-----------|", "-2-----------|", "-3----8------|"].map((l, i) => `${names[i] ?? ""}|${l}`);
    expect(played([page(lines, UNEVEN)])).toEqual(["1/3 2/3 3/0 4/0 5/2 6/3", "1/10 3/9 6/8"]);
    expect(readText([page(lines, UNEVEN)]).names).toEqual(names);
  });
});

describe("the names at the head of a tab", () => {
  it.each([
    ["The Paper Boats\nRow Them Home\nStandard tuning", "The Paper Boats", "Row Them Home"],
    ["Row Them Home\nAs recorded by The Paper Boats\nWords & Music by A. Nobody", "Row Them Home", "The Paper Boats"],
    ["Row Them Home Words & Music by A. Nobody\nTune down 1/2 step", "Row Them Home", ""],
    ["Row Them Home\n(Lead Guitar)\nTranscribed by A. Nobody", "Row Them Home", ""],
    ["Row Them Home\nThe Paper Boats Tabbed by A. Nobody", "Row Them Home", "The Paper Boats"],
    ["Row Them Home\nDropped C\nVerse", "Row Them Home", ""],
    ["Standard tuning\n\uE1D5 = 104\nIntro", "", ""],
    ["Rock = 98\nGuitar 1\nThe Paper Boats", "", ""],
    ["Tune down 1/2 step\nCapo 2", "", ""],
  ])("%j", (text, title, artist) => {
    expect(namesIn(text)).toEqual({ title, artist });
  });
});
