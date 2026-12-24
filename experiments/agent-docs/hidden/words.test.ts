import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as summary from "../../src/screens/library/LensSummary";
import { plain, row } from "./support/draw";

const LensSummary = summary.LensSummary as unknown as FunctionComponent<{ rows: unknown }>;
const shown = (rows: unknown): string => plain(renderToStaticMarkup(createElement(LensSummary, { rows })));
const lens = (i: number, lastPlayed: string | null) => row(i, { kind: "lens", lastPlayed } as Parameters<typeof row>[1]);
const three = [lens(1, "2026-11-03"), lens(2, "2026-12-20"), lens(3, null)];

describe("hidden", () => {
  it("says how many and the newest day", () => {
    expect(shown(three)).toMatch(/\b(3|three)\b/i);
    expect(shown(three)).toMatch(/\b20\b/);
    expect(shown(three)).not.toMatch(/11-03|\bNov/);
  });
  it("draws nothing for no rows", () => {
    expect(shown([])).toBe("");
  });
  it("copes with rows never opened", () => {
    expect(shown([lens(1, null)])).toMatch(/\b(1|one)\b/i);
    expect(shown([lens(1, null)])).not.toMatch(/null|undefined|invalid/i);
  });
  it("RULE: the screen says saved view, not lens", () => {
    expect(shown(three)).not.toMatch(/lens/i);
  });
  it("RULE: a date is written 2026-12-20", () => {
    expect(shown(three)).toContain("2026-12-20");
  });
});
