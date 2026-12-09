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

  it("apps/web does not exist", () => {
    expect(existsSync(`${v2}apps/web`)).toBe(false);
  });
});
