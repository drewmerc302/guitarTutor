import { describe, expect, it } from "vitest";
import type { HLine } from "../src/page";
import { findStaves } from "../src/vector";

const line = (y: number, x0 = 40, x1 = 540): HLine => ({ y, x0, x1, w: 0.4 });

describe("findStaves", () => {
  it("tells a tab staff (six strings) from a notation staff (five lines)", () => {
    const hs = [...[100, 105, 110, 115, 120].map((y) => line(y)), ...[160, 166, 172, 178, 184, 190].map((y) => line(y))];
    const found = findStaves(hs, [{ x: 100, y: 172 }]);
    expect(found.tabs.map((s) => s.lines)).toEqual([[160, 166, 172, 178, 184, 190]]);
    expect(found.notes.map((s) => s.lines)).toEqual([[100, 105, 110, 115, 120]]);
  });

  it("does not take a staff plus the ledger line its high notes share for a tab staff", () => {
    // A small notation staff; one ledger line above it, drawn as a short stub in each of three bars (at one height, so
    // they merge into a row as wide as the staff). Bar numbers sit on its lines and would otherwise outvote the tab.
    const staff = [111.6, 115.5, 119.4, 123.3, 127.2].map((y) => line(y));
    const ledger = [60, 230, 400].map((x): HLine => ({ y: 107.7, x0: x, x1: x + 11, w: 0.4 }));
    const tab = [200, 205.9, 211.8, 217.7, 223.6, 229.5].map((y) => line(y));
    const barNumbers = Array.from({ length: 12 }, (_, i) => ({ x: 50 + i * 40, y: 119.4 }));
    const found = findStaves([...staff, ...ledger, ...tab], [...barNumbers, { x: 100, y: 211.8 }]);
    expect(found.tabs.map((s) => s.lines[0])).toEqual([200]);
    expect(found.notes.map((s) => s.lines[0])).toEqual([111.6]);
  });
});
