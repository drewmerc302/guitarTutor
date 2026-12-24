import { describe, expect, it } from "vitest";
import { addSession, emptyLog, streak } from "../src/index.js";

const log = ["2026-03-01", "2026-03-02", "2026-03-03"].reduce((l, day) => addSession(l, day as Parameters<typeof addSession>[1], 5, "scales"), emptyLog());
const at = (day: string): number => streak(log, day as Parameters<typeof streak>[1]);

describe("hidden", () => {
  it("keeps yesterday's streak until the day is over", () => expect(at("2026-03-04")).toBe(3));
  it("counts today", () => expect(at("2026-03-03")).toBe(3));
  it("ends after a whole day without practice", () => expect(at("2026-03-05")).toBe(0));
});
