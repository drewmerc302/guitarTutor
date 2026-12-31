import { describe, expect, it } from "vitest";
import { artistsIn, typesIn } from "../../src/screens/library/itemType";
import { songsOf } from "../../src/screens/library/versions";
import { row } from "./support/draw";

const named = { title: "Row Them Home", artist: "The Paper Boats" };
// Newest first, as the library has them.
const sheet = row(5, { ...named, source: "Chord sheet", sheet: true });
const other = row(4, { title: "Last Train Blues", artist: "Nobody", lastPlayed: "2026-12-01" });
const pdf = row(3, { ...named, artist: "Paper Boats", source: "PDF" });
const warned = row(2, { ...named, warning: true });
const tab = row(1, { ...named });
const rows = [sheet, other, pdf, warned, tab];
const ids = (all: ReturnType<typeof songsOf>): string[][] => all.map((s) => s.versions.map((v) => v.id));

describe("songsOf", () => {
  it("brings the versions together, the one that gives the most first", () => {
    expect(ids(songsOf(rows, []))).toEqual([["item-1", "item-2", "item-3", "item-5"], ["item-4"]]);
  });

  it("opens the version that was played last, and the last of those of one day", () => {
    const day = "2026-12-20" as const;
    const played = [{ ...sheet, lastPlayed: day }, other, { ...pdf, lastPlayed: day }, warned, tab];
    expect(songsOf(played, ["item-3", "item-5"])[0]?.lead.id).toBe("item-3");
    expect(songsOf(played, ["item-5", "item-3"])[0]?.lead.id).toBe("item-5");
  });

  it("opens one with a broken rhythm last, even when it was played", () => {
    const broken = { ...tab, broken: true, warning: true, lastPlayed: "2026-12-20" as const };
    expect(ids(songsOf([sheet, pdf, broken], []))).toEqual([["item-3", "item-5", "item-1"]]);
  });

  it("puts a song where its newest version is, also when the oldest come first", () => {
    expect(songsOf([...rows].reverse(), [], "added", true).map((s) => s.lead.id)).toEqual(["item-4", "item-1"]);
    // Ordered by when they were played, it stands where the version that it opens does.
    expect(songsOf([other, sheet, pdf, warned, tab], [], "played").map((s) => s.lead.id)).toEqual(["item-4", "item-1"]);
  });
});

describe("what the songs can be narrowed to", () => {
  it("counts songs, and offers an artist once, under the name most songs have", () => {
    expect(artistsIn([...rows, row(6, { artist: null })])).toEqual([
      { key: "nobody", name: "Nobody", count: 1 },
      { key: "paperboats", name: "The Paper Boats", count: 1 },
      { key: "", name: "", count: 1 },
    ]);
    expect(typesIn(rows)).toEqual([
      { type: "Guitar Pro", count: 2 },
      { type: "PDF", count: 1 },
    ]);
  });
});
