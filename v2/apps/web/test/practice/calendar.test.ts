import { describe, expect, it } from "vitest";
import { dayByKey, lastDay, monthDays, monthFrom, tempoPoints, totalOf, totalOfMonth, weekStart } from "../../src/screens/practice/calendar";

describe("the months of the calendar", () => {
  it("lays a month out Monday first, with all its days", () => {
    // 1 December 2026 is a Tuesday; February 2028 has 29 days and begins on a Tuesday.
    expect(monthDays("2026-12").slice(0, 3)).toEqual([null, "2026-12-01", "2026-12-02"]);
    expect(monthDays("2026-12")).toHaveLength(32);
    expect(monthDays("2028-02").at(-1)).toBe("2028-02-29");
  });

  it("goes from month to month over the end of a year", () => {
    expect([monthFrom("2026-12", 1), monthFrom("2027-01", -1), monthFrom("2026-12", -13)]).toEqual(["2027-01", "2026-12", "2025-11"]);
  });

  it("moves by day and by week, and to the ends of the week", () => {
    expect(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "a"].map((key) => dayByKey("2026-12-01", key))).toEqual([
      "2026-11-30", "2026-12-02", "2026-11-24", "2026-12-08", "2026-11-30", "2026-12-06", null,
    ]);
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });
});

describe("the time that was practiced", () => {
  const days = { "2026-11-30": 40, "2026-12-01": 25, "2026-12-20": 0, "2026-12-31": 10 } as const;

  it("adds up the days of a span and of a month, and counts those with practice", () => {
    expect(totalOf(days, "2026-11-30", "2026-12-01")).toEqual({ minutes: 65, days: 2 });
    expect(totalOfMonth(days, "2026-12")).toEqual({ minutes: 35, days: 2 });
    expect(totalOfMonth(days, "2026-10")).toEqual({ minutes: 0, days: 0 });
  });

  it("finds the last day there was any", () => {
    expect(lastDay({ "2026-12-20": 0, "2026-12-02": 5, "2026-11-30": 40 })).toBe("2026-12-02");
    expect(lastDay({})).toBeNull();
  });
});

describe("the line of a tempo", () => {
  it("goes up when it got faster, stays inside its box, and draws a small change small", () => {
    const [first, last] = tempoPoints([80, 84], 100, 20);
    expect([first?.x, last?.x]).toEqual([0, 100]);
    expect((first?.y ?? 0) - (last?.y ?? 0)).toBeCloseTo(2);
    expect(tempoPoints([60, 160], 100, 20).map((p) => p.y)).toEqual([20, 0]);
    expect(tempoPoints([90], 100, 20)).toEqual([{ x: 100, y: 10 }]);
  });
});
