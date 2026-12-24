import { describe, expect, it } from "vitest";
import { importScore } from "../src/index.js";
import { bytesOf, importTex } from "./helpers.js";

/** What the import report must say about what a file holds and the app does not play as written (2026-12-24). */
const tab = (notes: string): string => `\\title "T"\n\\track "Guitar"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n${notes}\n`;
const codes = (notes: string): string[] => importTex(tab(notes)).report.issues.map((i) => i.code);

describe("the import report", () => {
  it("says once per track that whammy points are ignored", () => {
    const found = codes("5.3{tb (0 0 30 -4 60 0)}.2 7.3{tb (0 0 30 -4 60 0)}.2");
    expect(found.filter((c) => c === "whammy-ignored")).toHaveLength(1);
    expect(codes("5.3.2 7.3.2")).not.toContain("whammy-ignored");
  });

  it("warns of a bend on an open string and not of one on a fretted string", () => {
    expect(codes("0.3{be bend (0 0 30 4 60 4)}.1")).toContain("bend-on-open-string");
    expect(codes("7.3{be bend (0 0 30 4 60 4)}.1")).not.toContain("bend-on-open-string");
  });

  it("never repeats the bytes of a file it refuses", () => {
    const secret = "SECRET-MARKER-7391";
    for (const [filename, text] of [
      ["x.atex", `\\nonsense "${secret}" {{{`],
      ["x.gp5", `FICHIER GUITAR PRO v5.00${secret}`],
      ["x.gpx", `BCFZ${secret}`],
      ["x.gp", `PK\u0003\u0004${secret}`],
      ["x.musicxml", `<?xml version="1.0"?><score-partwise><${secret}`],
      ["x.bin", secret],
    ] as const) {
      const result = importScore(bytesOf(text), { filename });
      expect(result.ok, filename).toBe(false);
      expect(JSON.stringify(result), filename).not.toContain(secret);
    }
  });
});
