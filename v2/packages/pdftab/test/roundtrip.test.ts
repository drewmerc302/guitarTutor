import { describe, expect, it } from "vitest";
import { essence, fixtureScore, importTex, pdfOfFixture, read } from "./helpers";

/**
 * Fixture -> PDF drawn like a Guitar Pro export -> the reader -> alphaTex -> the importer: the same notes, techniques
 * and rhythm as the importer read from the fixture itself.
 */
const ROUND_TRIPS: readonly string[] = [
  "blues-12bar-bm",
  "hammer-pull",
  "eighth-triplets",
  "dead-note",
  "palm-mute",
  "let-ring",
  "vibrato",
  "bend-full",
  "bend-half",
  "slide-legato",
  "slide-in-below",
  "slide-out-down",
];

describe("fixture -> PDF -> reader -> importer", () => {
  for (const name of ROUND_TRIPS) {
    it(`${name} comes back with the same notes, techniques and rhythm`, async () => {
      const result = await read(await pdfOfFixture(name));
      if (!result.ok) throw new Error(result.message);
      expect(result.report.reader).toBe("vector");
      expect(result.report.guessedBars).toEqual([]);
      expect(result.report.rhythmGuessed).toBe(false);
      expect(essence(importTex(result.alphaTex).score)).toEqual(essence(fixtureScore(name).score));
    });
  }

  it("reads the heading, the tempo and a tuning the PDF prints", async () => {
    const result = await read(await pdfOfFixture("hammer-pull", { title: "Warm up", artist: "Nobody", tuning: "E A D G B E", tempo: 96 }));
    if (!result.ok) throw new Error(result.message);
    expect(result.title).toBe("Warm up");
    expect(result.artist).toBe("Nobody");
    expect(result.report.tempoRead).toBe(true);
    expect(result.report.tuningRead).toBe(true);
    expect(result.alphaTex).toContain("\\tempo 96");
  });
});
