import { describe, expect, it } from "vitest";
import { safeText } from "../../src/design/text";
import { dayWords, sizeWords } from "../../src/screens/library/text";

describe("safeText", () => {
  it("leaves ordinary names alone", () => {
    expect(safeText("Minor blues in B")).toBe("Minor blues in B");
    expect(safeText("Étude no. 3, ホテル・カリフォルニア")).toBe("Étude no. 3, ホテル・カリフォルニア");
  });

  it("takes out control, bidirectional and zero-width characters", () => {
    expect(safeText("a\u0000b\u0007c")).toBe("abc");
    // Right-to-left override and isolate marks, and a zero-width space.
    expect(safeText("evil\u202Etxt.gp5\u2066\u200B")).toBe("eviltxt.gp5");
  });

  it("turns line breaks, tabs and runs of spaces into one space", () => {
    expect(safeText("  one\n\ntwo\tthree   four\u2028five  ")).toBe("one two three four five");
  });

  it("cuts a very long text to the limit, ending in an ellipsis", () => {
    const out = safeText("x".repeat(10_000));
    expect([...out]).toHaveLength(160);
    expect(out.endsWith("\u2026")).toBe(true);
    expect([...safeText("y".repeat(50), 10)]).toHaveLength(10);
    expect(safeText("short", 10)).toBe("short");
  });

  it("counts characters, not code units, and never splits a pair", () => {
    const out = safeText("\u{1F3B8}".repeat(30), 10);
    expect([...out]).toEqual([..."\u{1F3B8}".repeat(9), "\u2026"]);
  });

  it("cuts back stacked combining marks", () => {
    const zalgo = `a${"\u0301".repeat(60)}b`;
    expect(safeText(zalgo)).toBe(`a${"\u0301".repeat(3)}b`);
  });

  it("keeps markup as plain characters", () => {
    expect(safeText('<img src=x onerror="alert(1)">')).toBe('<img src=x onerror="alert(1)">');
  });
});

describe("sizeWords", () => {
  it("says bytes, kilobytes and megabytes", () => {
    expect(sizeWords(0)).toBe("0 bytes");
    expect(sizeWords(999)).toBe("999 bytes");
    expect(sizeWords(340_000)).toBe("340 KB");
    expect(sizeWords(12_400_000)).toBe("12.4 MB");
    expect(sizeWords(20 * 1024 * 1024)).toBe("21 MB");
  });

  it("copes with what is not a size", () => {
    expect(sizeWords(Number.NaN)).toBe("");
    expect(sizeWords(-5)).toBe("");
  });
});

describe("dayWords", () => {
  it("writes a day for reading", () => {
    expect(dayWords("2026-12-20")).toBe("20 Dec 2026");
    expect(dayWords("2026-01-05")).toBe("5 Jan 2026");
  });

  it("gives nothing for what is not a day", () => {
    expect(dayWords(null)).toBe("");
    expect(dayWords("yesterday")).toBe("");
    expect(dayWords("2026-13-40")).toBe("");
  });
});
