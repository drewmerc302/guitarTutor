import type { ClickLevel } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import {
  ACCENT_LABELS,
  CLICK_WORDS,
  DIRECTION_LABELS,
  PATTERN_LABELS,
  RHYTHM_LABELS,
  SUBDIVISION_LABELS,
  clickName,
  clockWords,
  dayWords,
  minutesWords,
  timeWords,
} from "../../src/screens/practice/words";
import { TODAY } from "./support/days";

describe("time and counts in words", () => {
  it("writes a clock as minutes and seconds", () => {
    expect([0, 5, 65, 600, 3725].map(clockWords)).toEqual(["0:00", "0:05", "1:05", "10:00", "62:05"]);
    expect([-4, Number.NaN, Number.POSITIVE_INFINITY].map(clockWords)).toEqual(["0:00", "0:00", "0:00"]);
    expect(clockWords(59.9)).toBe("0:59");
  });

  it("says minutes, one or many", () => {
    expect([1, 2, 25].map(minutesWords)).toEqual(["1 minute", "2 minutes", "25 minutes"]);
    expect(minutesWords(12.4)).toBe("12 minutes");
  });

  it("says a long time in hours", () => {
    expect([0, 57, 60, 90, 736].map(timeWords)).toEqual(["0 min", "57 min", "1 h", "1 h 30 min", "12 h 16 min"]);
  });

  it("says what was practised on a day, or that nothing was", () => {
    expect(dayWords(TODAY, 25)).toBe("Mon 2026-12-21: 25 minutes");
    expect(dayWords(TODAY, 1)).toBe("Mon 2026-12-21: 1 minute");
    expect(dayWords(TODAY, 0)).toBe("Mon 2026-12-21: no practice");
  });
});

describe("clicks", () => {
  it("names a click by its beat and its place in the beat, and says how loud it is", () => {
    expect(clickName(0, 1, "accent")).toBe("Beat 1: loud");
    expect(clickName(2, 1, "normal")).toBe("Beat 3: normal");
    expect(clickName(3, 2, "soft")).toBe("Beat 2, second click: soft");
    expect(clickName(4, 4, "silent")).toBe("Beat 2: silent");
    expect(clickName(7, 4, "normal")).toBe("Beat 2, fourth click: normal");
  });

  it("has a word for each level", () => {
    const levels: ClickLevel[] = ["accent", "normal", "soft", "silent"];
    expect(levels.map((l) => CLICK_WORDS[l])).toEqual(["loud", "normal", "soft", "silent"]);
  });
});

describe("labels", () => {
  const tables = [PATTERN_LABELS, RHYTHM_LABELS, DIRECTION_LABELS, ACCENT_LABELS, SUBDIVISION_LABELS];

  it("are short, distinct and plain", () => {
    for (const table of tables) {
      const labels = Object.values(table);
      expect(new Set(labels).size).toBe(labels.length);
      for (const label of labels) {
        expect(label.length).toBeGreaterThan(0);
        expect(label.length).toBeLessThanOrEqual(24);
        expect(label).not.toMatch(/\u2014|[-]{2}|\d\.\d/);
      }
    }
  });
});
