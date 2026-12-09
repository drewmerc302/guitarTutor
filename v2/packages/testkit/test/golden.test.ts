import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expectGolden, fixturesDir, goldenPath } from "../src/index";

let dir: string;
const saved = { u: process.env["GT_GOLDEN_UPDATE"], r: process.env["GT_GOLDEN_REASON"] };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gt-golden-"));
  delete process.env["GT_GOLDEN_UPDATE"];
  delete process.env["GT_GOLDEN_REASON"];
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [k, v] of [
    ["GT_GOLDEN_UPDATE", saved.u],
    ["GT_GOLDEN_REASON", saved.r],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("goldenPath", () => {
  it("joins parts under the fixtures directory", () => {
    expect(goldenPath("alpha", "frames.txt")).toBe(join(fixturesDir(), "alpha", "frames.txt"));
  });
});

describe("expectGolden", () => {
  it("passes on an exact match and fails otherwise", () => {
    const file = join(dir, "g.txt");
    writeFileSync(file, "abc\n");
    expectGolden("abc\n", file);
    expect(() => expectGolden("abc", file)).toThrow();
  });
  it("fails when the golden file is missing", () => {
    expect(() => expectGolden("x", join(dir, "none.txt"))).toThrow(/none\.txt/);
  });
  it("refuses to update without a reason", () => {
    const file = join(dir, "g.txt");
    writeFileSync(file, "old");
    process.env["GT_GOLDEN_UPDATE"] = "1";
    expect(() => expectGolden("new", file)).toThrow(/GT_GOLDEN_REASON/);
    process.env["GT_GOLDEN_REASON"] = "";
    expect(() => expectGolden("new", file)).toThrow(/GT_GOLDEN_REASON/);
    expect(readFileSync(file, "utf8")).toBe("old");
  });
  it("writes the file when update and reason are set", () => {
    const file = join(dir, "sub", "g.txt");
    process.env["GT_GOLDEN_UPDATE"] = "1";
    process.env["GT_GOLDEN_REASON"] = "fix bend rounding";
    expectGolden("new", file);
    expect(readFileSync(file, "utf8")).toBe("new");
  });
});
