import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const v2 = fileURLToPath(new URL("../../", import.meta.url));

const packages = [
  "contracts",
  "theory",
  "fretboard",
  "score",
  "importers",
  "timeline",
  "lens",
  "generators",
  "practice",
  "audioplan",
  "viewmodels",
  "persistence",
  "testkit",
];

describe("v2 scaffold", () => {
  for (const dir of [...packages.map((p) => `packages/${p}`), "apps/cli"]) {
    it(`${dir} has package.json and src/index.ts`, () => {
      expect(existsSync(`${v2}${dir}/package.json`), `${dir}/package.json missing`).toBe(true);
      expect(existsSync(`${v2}${dir}/src/index.ts`), `${dir}/src/index.ts missing`).toBe(true);
    });
  }

  // Gate E passed and the owner approved the freeze (P2 kickoff), so apps/web
  // exists. Gates H and U passed on 2026-12-21 and the owner approved the
  // screens, so the P3 folders of 05 section 4 are here (ledger J42).
  it("apps/web has the session, the four screens and the shell", () => {
    expect(existsSync(`${v2}apps/web/package.json`)).toBe(true);
    for (const dir of ["session", "shell", ...["play", "explore", "practice", "library"].map((d) => `screens/${d}`)]) {
      expect(existsSync(`${v2}apps/web/src/${dir}/index.ts`), `apps/web/src/${dir}/index.ts`).toBe(true);
    }
  });
});
