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
  // now exists. Gates H and U passed on 2026-12-21, which opens WP-50 (design)
  // and WP-51 (neck); the screens and shell wait for the owner's look at the
  // neck (05 section 4, P3 write sets; ledger J42).
  it("apps/web holds the harness, design and neck: no P3 screens or shell folders yet", () => {
    expect(existsSync(`${v2}apps/web/package.json`)).toBe(true);
    for (const p3 of ["screens", "shell"]) {
      expect(existsSync(`${v2}apps/web/src/${p3}`), `apps/web/src/${p3}`).toBe(false);
    }
  });
});
