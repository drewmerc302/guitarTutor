import { describe, expect, it } from "vitest";
import { dateWords } from "../../src/design/dates";

/** One function writes a date for every screen (04 section 6.2): 2026-12-20, with the short weekday first where it helps. */
describe("dateWords", () => {
  it("writes a day year, month, day", () => {
    expect(dateWords("2026-12-20")).toBe("2026-12-20");
  });

  it("keeps the leading zeros of a single-digit month and day", () => {
    expect(dateWords("2026-01-05")).toBe("2026-01-05");
    expect(dateWords("2027-09-01")).toBe("2027-09-01");
  });

  it("gives nothing for what is not a day", () => {
    expect(dateWords(null)).toBe("");
    expect(dateWords("yesterday")).toBe("");
    expect(dateWords("2026-13-40")).toBe("");
    expect(dateWords("2026-02-30")).toBe("");
    expect(dateWords("2026-1-5")).toBe("");
    expect(dateWords("yesterday", true)).toBe("");
  });

  it("puts the short weekday first when asked", () => {
    expect(dateWords("2026-12-21", true)).toBe("Mon 2026-12-21");
    expect(dateWords("2026-12-20", true)).toBe("Sun 2026-12-20");
    expect(dateWords("2026-09-01", true)).toBe("Tue 2026-09-01");
  });

  it("gets the weekday right across a year boundary", () => {
    expect(dateWords("2026-12-31", true)).toBe("Thu 2026-12-31");
    expect(dateWords("2027-01-01", true)).toBe("Fri 2027-01-01");
    expect(dateWords("2027-01-03", true)).toBe("Sun 2027-01-03");
  });
});
