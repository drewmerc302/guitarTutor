import type { ClickLevel, IsoDate } from "@gt/contracts";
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
  dateWords,
  dayWords,
  daysWords,
  heatmapWeeks,
  minutesWords,
  heatmapMove,
  type HeatmapKey,
} from "../../src/screens/practice/words";
import { TODAY, span } from "./support/days";

describe("time and counts in words", () => {
  it("writes a clock as minutes and seconds", () => {
    expect([0, 5, 65, 600, 3725].map(clockWords)).toEqual(["0:00", "0:05", "1:05", "10:00", "62:05"]);
    expect([-4, Number.NaN, Number.POSITIVE_INFINITY].map(clockWords)).toEqual(["0:00", "0:00", "0:00"]);
    expect(clockWords(59.9)).toBe("0:59");
  });

  it("says minutes and days, one or many", () => {
    expect([1, 2, 25].map(minutesWords)).toEqual(["1 minute", "2 minutes", "25 minutes"]);
    expect([0, 1, 3].map(daysWords)).toEqual(["0 days", "1 day", "3 days"]);
    expect(minutesWords(12.4)).toBe("12 minutes");
  });

  it("names a day with its weekday", () => {
    expect(dateWords(TODAY)).toBe("Monday 21 December");
    expect(dateWords("2026-09-01")).toBe("Tuesday 1 September");
    expect(dateWords("2027-01-03")).toBe("Sunday 3 January");
  });

  it("says what was practised on a day, or that nothing was", () => {
    expect(dayWords(TODAY, 25)).toBe("Monday 21 December: 25 minutes");
    expect(dayWords(TODAY, 1)).toBe("Monday 21 December: 1 minute");
    expect(dayWords(TODAY, 0)).toBe("Monday 21 December: no practice");
  });
});

describe("the heatmap as weeks", () => {
  it("lays the days out Monday first, with gaps where the span does not reach", () => {
    const cells = span(TODAY);
    const weeks = heatmapWeeks(cells);
    // 1 September is a Tuesday and today is a Monday: 17 columns of seven.
    expect(weeks).toHaveLength(17);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.[0]).toBeNull();
    expect(weeks[0]?.[1]?.date).toBe("2026-09-01");
    expect(weeks[16]?.[0]?.date).toBe(TODAY);
    expect(weeks[16]?.slice(1)).toEqual([null, null, null, null, null, null]);
    expect(weeks.flat().filter((c) => c !== null)).toEqual(cells);
  });

  it("puts every day in the row of its weekday", () => {
    const weeks = heatmapWeeks(span("2026-12-23"));
    for (const week of weeks) {
      week.forEach((cell, row) => {
        if (cell !== null) expect((new Date(`${cell.date}T00:00:00Z`).getUTCDay() + 6) % 7).toBe(row);
      });
    }
  });

  it("has no weeks for no days", () => {
    expect(heatmapWeeks([])).toEqual([]);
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

describe("moving about the heatmap", () => {
  // Monday 21 December ends 112 days that start on a Tuesday: the first week has no Monday, the last has only its Monday.
  const weeks = heatmapWeeks(span(TODAY));
  const at = (w: number, row: number): IsoDate | undefined => weeks[w]?.[row]?.date;
  const go = (w: number, row: number, key: HeatmapKey): IsoDate | null => heatmapMove(weeks, at(w, row) as IsoDate, key);

  it("goes a day or a week with the arrow keys, and stays where there is no day", () => {
    expect(go(5, 3, "ArrowRight")).toBe(at(6, 3));
    expect(go(5, 3, "ArrowLeft")).toBe(at(4, 3));
    expect(go(5, 3, "ArrowDown")).toBe(at(5, 4));
    expect(go(5, 3, "ArrowUp")).toBe(at(5, 2));
    expect(go(5, 0, "ArrowUp")).toBeNull();
    expect(go(5, 6, "ArrowDown")).toBeNull();
    expect(go(16, 0, "ArrowRight")).toBeNull();
    expect(go(0, 1, "ArrowLeft")).toBeNull();
  });

  it("goes to the first and the last day of the week with Home and End", () => {
    expect(go(5, 3, "Home")).toBe(at(5, 0));
    expect(go(5, 3, "End")).toBe(at(5, 6));
    expect(go(0, 3, "Home")).toBe(at(0, 1));
    expect(go(16, 0, "End")).toBeNull();
    expect(go(5, 0, "Home")).toBeNull();
  });

  it("goes four weeks with Page Up and Page Down, as far as there are any", () => {
    expect(go(5, 3, "PageDown")).toBe(at(9, 3));
    expect(go(9, 3, "PageUp")).toBe(at(5, 3));
    expect(go(14, 2, "PageDown")).toBe(at(15, 2));
    expect(go(2, 4, "PageUp")).toBe(at(0, 4));
    expect(go(1, 0, "PageUp")).toBeNull();
    expect(go(16, 0, "PageDown")).toBeNull();
  });

  it("does not move from a day that is not in the grid", () => {
    expect(heatmapMove(weeks, "2020-01-01" as IsoDate, "Home")).toBeNull();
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
