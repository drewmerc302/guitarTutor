import { describe, expect, it } from "vitest";
import { LABEL_WORDS, PLACES, capoWords, delayWords, pageTitle, replaceWords, tuningWords } from "../../src/shell/words";

describe("words of the shell", () => {
  it("names the four destinations in the order of the navigation", () => {
    expect(PLACES.map((p) => p.screen)).toEqual(["play", "explore", "practice", "library"]);
    expect(PLACES.map((p) => p.name)).toEqual(["Play", "Explore", "Practice", "Library"]);
  });

  it("puts the song before the screen in the title of the page, and the app last", () => {
    expect(pageTitle("library", null)).toBe("Library | Guitar Tutor");
    expect(pageTitle("play", "Blues in B")).toBe("Blues in B | Play | Guitar Tutor");
    expect(pageTitle("play", null)).toBe("Play | Guitar Tutor");
  });

  it("says the capo and the tuning the way a guitarist does", () => {
    expect(capoWords(0)).toBe("No capo");
    expect(capoWords(2)).toBe("Capo 2");
    expect(tuningWords({ tuningLabel: "Drop D", capo: 0 })).toBe("Drop D");
    expect(tuningWords({ tuningLabel: "Drop D", capo: 2 })).toBe("Drop D, capo 2");
  });

  it("calls every label mode by a word of its own", () => {
    const words = Object.values(LABEL_WORDS);
    expect(words).toHaveLength(4);
    expect(new Set(words).size).toBe(4);
    expect(words.every((w) => w !== "")).toBe(true);
  });

  it("writes the sound delay with its sign and no decimals", () => {
    expect(delayWords(0)).toBe("0 ms");
    expect(delayWords(80)).toBe("+80 ms");
    expect(delayWords(-120)).toBe("\u2212120 ms");
  });

  it("says what a profile file replaces, naming the file", () => {
    const text = replaceWords("my-profile.json");
    expect(text).toContain("my-profile.json");
    expect(text).toMatch(/replace/i);
    expect(text).toMatch(/practice log/);
  });
});
