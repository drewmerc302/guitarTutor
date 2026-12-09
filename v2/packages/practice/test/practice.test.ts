import { fcParams } from "@gt/testkit";
import type { IsoDate, ItemStats, PracticeLog } from "@gt/contracts";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addSession,
  dateFromDayNumber,
  dayNumber,
  emptyItemStats,
  emptyLog,
  heatmap,
  itemWeight,
  lapTrainer,
  localDay,
  recordAttempt,
  streak,
  isIsoDate,
} from "../src/index.js";

function logWith(...entries: [IsoDate, number][]): PracticeLog {
  let log = emptyLog();
  for (const [d, m] of entries) log = addSession(log, d, m, "scales");
  return log;
}

describe("practice log", () => {
  it("addSession accumulates minutes per day and per focus", () => {
    let log = addSession(emptyLog(), "2026-03-01", 10, "scales");
    log = addSession(log, "2026-03-01", 5, "songs");
    log = addSession(log, "2026-03-01", 7, "scales");
    expect(log.days["2026-03-01"]).toEqual({ minutes: 22, byFocus: { scales: 17, songs: 5 } });
    expect(log.focusMinutes).toEqual({ scales: 17, songs: 5 });
  });

  it("addSession tracks the best streak", () => {
    const log = logWith(["2026-03-01", 5], ["2026-03-02", 5], ["2026-03-03", 5], ["2026-03-10", 5]);
    expect(log.bestStreak).toBe(3);
  });

  it("PR-1 three consecutive days give a streak of 3", () => {
    const log = logWith(["2026-03-01", 5], ["2026-03-02", 5], ["2026-03-03", 5]);
    expect(streak(log, "2026-03-03")).toBe(3);
  });

  it("PR-2 a streak ending yesterday still counts today until the day ends", () => {
    const log = logWith(["2026-03-01", 5], ["2026-03-02", 5], ["2026-03-03", 5]);
    expect(streak(log, "2026-03-04")).toBe(3);
  });

  it("PR-2 a gap of one full day resets the streak", () => {
    const log = logWith(["2026-03-01", 5], ["2026-03-02", 5], ["2026-03-03", 5]);
    expect(streak(log, "2026-03-05")).toBe(0);
  });

  it("PR-2 streak across month and year boundaries", () => {
    const log = logWith(["2026-12-30", 5], ["2026-12-31", 5], ["2027-01-01", 5]);
    expect(streak(log, "2027-01-01")).toBe(3);
  });

  it("PR-3 heatmap levels by minutes in a day", () => {
    const entries: [IsoDate, number][] = [
      ["2026-03-02", 1],
      ["2026-03-03", 19],
      ["2026-03-04", 20],
      ["2026-03-05", 39],
      ["2026-03-06", 40],
      ["2026-03-07", 59],
      ["2026-03-08", 60],
    ];
    const cells = heatmap(logWith(...entries), 2, "2026-03-08");
    const level = (d: string) => cells.find((c) => c.date === d)?.level;
    expect(cells).toHaveLength(14);
    expect(cells[0]?.date).toBe("2026-02-23");
    expect(cells[13]?.date).toBe("2026-03-08");
    expect(level("2026-03-01")).toBe(0);
    expect(entries.map(([d]) => level(d))).toEqual([1, 1, 2, 2, 3, 3, 4]);
    expect(cells[13]?.minutes).toBe(60);
  });

  it("PR-4 dates use the local calendar day (offset 0)", () => {
    const base = Date.UTC(2026, 2, 1, 23, 59);
    const next = Date.UTC(2026, 2, 2, 0, 1);
    expect(localDay(base, 0)).toBe("2026-03-01");
    expect(localDay(next, 0)).toBe("2026-03-02");
  });

  it("PR-4 the day boundary follows the supplied offset", () => {
    const t = Date.UTC(2026, 2, 1, 23, 30);
    expect(localDay(t, 60)).toBe("2026-03-02");
    expect(localDay(Date.UTC(2026, 2, 1, 0, 30), -60)).toBe("2026-02-28");
  });

  it("PR-4 localDay handles leap days and pre-epoch times", () => {
    expect(localDay(Date.UTC(2028, 1, 29, 12), 0)).toBe("2028-02-29");
    expect(localDay(-1, 0)).toBe("1969-12-31");
  });
});

describe("items and lap trainer", () => {
  it("PR-5 lapTrainer step 4 every 2 laps from 80 to 100 reaches 100 at lap 11 and holds", () => {
    const cfg = { start: 80, step: 4, every: 2, max: 100 };
    expect([1, 2, 3, 4, 5].map((l) => lapTrainer(cfg, l))).toEqual([80, 80, 84, 84, 88]);
    expect(lapTrainer(cfg, 10)).toBe(96);
    expect(lapTrainer(cfg, 11)).toBe(100);
    expect(lapTrainer(cfg, 12)).toBe(100);
    expect(lapTrainer(cfg, 500)).toBe(100);
  });

  it("PR-6 bestBpm only increases when the attempt is marked clean", () => {
    let m = recordAttempt({}, "song", { bpm: 100, clean: false, date: "2026-03-01" });
    expect(m["song"]?.bestBpm).toBeNull();
    m = recordAttempt(m, "song", { bpm: 90, clean: true, date: "2026-03-01" });
    expect(m["song"]?.bestBpm).toBe(90);
    m = recordAttempt(m, "song", { bpm: 120, clean: false, date: "2026-03-02" });
    expect(m["song"]?.bestBpm).toBe(90);
    m = recordAttempt(m, "song", { bpm: 80, clean: true, date: "2026-03-03" });
    expect(m["song"]?.bestBpm).toBe(90);
    m = recordAttempt(m, "song", { bpm: 95, clean: true, date: "2026-03-04" });
    expect(m["song"]).toMatchObject({ bestBpm: 95, lastPlayed: "2026-03-04", laps: 5, attempts: 5, correct: 3 });
  });

  it("PR-7 itemWeight values", () => {
    const stats = (attempts: number, correct: number): ItemStats => ({ ...emptyItemStats(), attempts, correct });
    expect(itemWeight(emptyItemStats())).toBeCloseTo(3.0, 2);
    expect(itemWeight(stats(10, 10))).toBeCloseTo(1.33, 2);
    expect(itemWeight(stats(10, 0))).toBeCloseTo(4.67, 2);
  });
});

describe("properties", () => {
  it("itemWeight is always within [1, 5]", () => {
    fc.assert(
      fc.property(fc.nat(10_000), fc.nat(10_000), (a, c) => {
        const w = itemWeight({ ...emptyItemStats(), attempts: a, correct: Math.min(a, c) });
        return w >= 1 && w <= 5;
      }),
      fcParams,
    );
  });

  it("addSession and recordAttempt never mutate their input", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40_000 }),
        fc.integer({ min: 1, max: 300 }),
        fc.constantFrom("scales", "songs"),
        fc.integer({ min: 40, max: 220 }),
        fc.boolean(),
        (n, minutes, focus, bpm, clean) => {
          const date = dateFromDayNumber(n);
          const log = logWith([dateFromDayNumber(n - 1), 12], [date, 3]);
          const logBefore = structuredClone(log);
          addSession(log, date, minutes, focus);
          expect(log).toEqual(logBefore);
          const map = recordAttempt({}, "x", { bpm: 100, clean: true, date });
          const mapBefore = structuredClone(map);
          recordAttempt(map, "x", { bpm, clean, date });
          expect(map).toEqual(mapBefore);
        },
      ),
      fcParams,
    );
  });

  it("localDay agrees with day-number arithmetic round trip", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100_000, max: 200_000 }), (n) => {
        expect(dayNumber(dateFromDayNumber(n))).toBe(n);
      }),
      fcParams,
    );
    fc.assert(
      fc.property(
        fc.integer({ min: -2_000_000_000_000, max: 8_000_000_000_000 }),
        fc.integer({ min: -840, max: 840 }),
        (ms, off) => {
          const expected = Math.floor((Math.floor(ms / 60_000) + off) / 1440);
          expect(dayNumber(localDay(ms, off))).toBe(expected);
        },
      ),
      fcParams,
    );
  });
});

describe("WP-29 gate fixes", () => {
  const keys = ["constructor", "__proto__", "toString", "valueOf", "hasOwnProperty"];

  it("prototype-named focus and item ids behave like any key", () => {
    for (const k of keys) {
      let log = addSession(emptyLog(), "2026-03-01", 10, k);
      log = addSession(log, "2026-03-01", 5, k);
      expect(Object.getOwnPropertyDescriptor(log.focusMinutes, k)?.value).toBe(15);
      expect(Object.getOwnPropertyDescriptor(log.days["2026-03-01"]?.byFocus, k)?.value).toBe(15);
      const a = { date: "2026-03-01" as IsoDate, bpm: 100, clean: true };
      const s = recordAttempt(recordAttempt({}, k, a), k, a);
      expect(Object.getOwnPropertyDescriptor(s, k)?.value.attempts).toBe(2);
    }
  });

  it("invalid dates are rejected or skipped", () => {
    for (const bad of ["abc", "2024-13-45", "2023-02-31", "2024-1-5", "2024-01-05T00", ""]) {
      expect(isIsoDate(bad)).toBe(false);
      const log = emptyLog();
      expect(addSession(log, bad as IsoDate, 10, "x")).toBe(log);
      expect(streak(log, bad as IsoDate)).toBe(0);
      expect(heatmap(log, 2, bad as IsoDate)).toEqual([]);
      const stats = {};
      expect(recordAttempt(stats, "i", { date: bad as IsoDate, bpm: 90, clean: true })).toBe(stats);
    }
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2023-02-29")).toBe(false);
  });

  it("NaN, infinite, zero and negative minutes are ignored", () => {
    let log = addSession(emptyLog(), "2026-03-01", 10, "x");
    for (const m of [Number.NaN, Infinity, -Infinity, -5, 0]) {
      expect(addSession(log, "2026-03-02", m, "x")).toBe(log);
    }
    log = addSession(log, "2026-03-02", 5, "x");
    expect(log.bestStreak).toBe(2);
    expect(log.focusMinutes).toEqual({ x: 15 });
  });

  it("lapTrainer clamps bad configs and heatmap caps weeks", () => {
    expect(lapTrainer({ start: 60, step: -5, every: 1, max: 100 }, 5)).toBe(60);
    expect(lapTrainer({ start: 60, step: 5, every: 1, max: 50 }, 1)).toBe(50);
    expect(heatmap(emptyLog(), Infinity, "2026-03-01")).toHaveLength(520 * 7);
  });

  it("lapTrainer falls back to defaults on NaN inputs", () => {
    const nan = Number.NaN;
    expect(lapTrainer({ start: nan, step: nan, every: nan, max: nan }, nan)).toBe(60);
    expect(lapTrainer({ start: 80, step: 4, every: 2, max: 100 }, nan)).toBe(80);
  });

  it("recordAttempt keeps the latest lastPlayed and ignores non-finite bpm", () => {
    let m = recordAttempt({}, "a", { bpm: 100, clean: true, date: "2026-03-05" });
    m = recordAttempt(m, "a", { bpm: Number.NaN, clean: true, date: "2026-03-01" });
    m = recordAttempt(m, "a", { bpm: Infinity, clean: true, date: "2026-03-02" });
    expect(m["a"]?.lastPlayed).toBe("2026-03-05");
    expect(m["a"]?.bestBpm).toBe(100);
    expect(m["a"]?.attempts).toBe(3);
  });

  it("itemWeight clamps to 1..5 and defaults to 3 on non-finite input", () => {
    expect(itemWeight({ attempts: 2, correct: 50 })).toBe(1);
    expect(itemWeight({ attempts: -1.5, correct: -50 })).toBe(5);
    expect(itemWeight({ attempts: Number.NaN, correct: 1 })).toBe(3);
    expect(itemWeight({ attempts: 1, correct: Infinity })).toBe(3);
  });

  it("localDay never yields NaN and clamps years to 0000-9999", () => {
    expect(localDay(Number.NaN, 0)).toBe("1970-01-01");
    expect(localDay(Infinity, 0)).toBe("1970-01-01");
    expect(localDay(0, Number.NaN)).toBe("1970-01-01");
    expect(localDay(8.64e15, 0)).toBe("9999-12-31");
    expect(localDay(-8.64e15, 0)).toBe("0000-01-01");
  });
});
