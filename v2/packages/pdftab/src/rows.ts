/** The characters of a page put into rows by where they stand, never by the order the file paints them in. */

import type { Budget } from "./limits";
import type { Glyph, PageData } from "./page";

/** A row of characters on one baseline. */
export interface Row {
  glyphs: Glyph[];
  base: number;
  size: number;
  page: number;
}

/** Letters that mean something only in the font they came in: a mark drawn beside a chord. */
const PRIVATE = /[\u{E000}-\u{F8FF}]/u;

/** The rows of a page from the top down, each from left to right. */
export function rowsOf(page: PageData, budget: Budget): Row[] {
  const rows: Row[] = [];
  const sorted = page.chars.filter((g) => g.c.trim() !== "" && !PRIVATE.test(g.c)).sort((a, b) => a.y1 - b.y1);
  for (const g of sorted) {
    budget.tick();
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(g.y1 - row.base) < Math.min(row.size, g.size) * 0.35) row.glyphs.push(g);
    else rows.push({ glyphs: [g], base: g.y1, size: g.size, page: page.number });
  }
  for (const row of rows) row.glyphs.sort((a, b) => a.x0 - b.x0);
  return rows;
}
