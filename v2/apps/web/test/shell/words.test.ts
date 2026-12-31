import { describe, expect, it } from "vitest";
import { LABEL_OPTIONS } from "../../src/session";
import { PLACES, capoWords, delayWords, pageTitle, replaceWords, tapWords } from "../../src/shell/words";

describe("words of the shell", () => {
  it("names the two destinations in the order of the navigation", () => {
    expect(PLACES.map((p) => p.place)).toEqual(["practice", "library", "progress"]);
    expect(PLACES.map((p) => p.name)).toEqual(["Practice", "Songs", "Progress"]);
  });

  it("puts the song before the screen in the title of the page, and the app last", () => {
    expect(pageTitle("library", null)).toBe("Songs | Guitar Tutor");
    expect(pageTitle("progress", null)).toBe("Progress | Guitar Tutor");
    expect(pageTitle("play", "Blues in B")).toBe("Blues in B | Play along | Guitar Tutor");
    expect(pageTitle("play", null)).toBe("Play along | Guitar Tutor");
  });

  it("says the capo the way a guitarist does", () => {
    expect(capoWords(0)).toBe("No capo");
    expect(capoWords(2)).toBe("Capo 2");
  });

  it("calls every label mode by a word of its own", () => {
    const words = LABEL_OPTIONS.map((o) => o.label);
    expect(words).toHaveLength(4);
    expect(new Set(words).size).toBe(4);
    expect(words.every((w) => w !== "")).toBe(true);
  });

  it("writes the sound delay with its sign and no decimals", () => {
    expect(delayWords(0)).toBe("0 ms");
    expect(delayWords(80)).toBe("+80 ms");
    expect(delayWords(-120)).toBe("\u2212120 ms");
  });

  it("says what a saved copy holds and replaces, to follow the file's name", () => {
    const holds = { savedOn: "2026-12-30" as const, songs: 62, bookmarks: 1, saved: 26, bestTempos: 0, sessions: 1158, withoutFile: 1, unread: 0 };
    expect(replaceWords(holds)).toBe(
      "was saved on 2026-12-30. It has 62 songs, 1 bookmark, 26 saved items, 1,158 practice sessions and your settings. The file of 1 song could not be read and is not in it. They will replace yours. What only this device has stays. This cannot be undone.",
    );
    expect(replaceWords(null)).toMatch(/^is an older copy, without songs\. .*practice log/);
  });

  it("counts the taps of a measurement in a few plain words", () => {
    expect(tapWords(3, 5)).toBe("3 taps, 5 to go");
    expect(tapWords(1, 7)).toBe("1 tap, 7 to go");
    expect(tapWords(8, 0)).toBe("8 taps. That is enough.");
  });
});
