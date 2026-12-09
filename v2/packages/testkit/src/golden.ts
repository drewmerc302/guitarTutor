import { strictEqual } from "node:assert";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fixturesDir } from "./fixtures";

/** Path of a golden file: `parts` joined under the fixtures directory (`v2/fixtures`). */
export function goldenPath(...parts: string[]): string {
  return join(fixturesDir(), ...parts);
}

/**
 * Compares `actual` with the golden `file` exactly. With env
 * `GT_GOLDEN_UPDATE=1` it writes the file instead, but only when env
 * `GT_GOLDEN_REASON` is a non-empty string; otherwise it throws.
 */
export function expectGolden(actual: string, file: string): void {
  if (process.env["GT_GOLDEN_UPDATE"] === "1") {
    const reason = process.env["GT_GOLDEN_REASON"];
    if (reason === undefined || reason.trim() === "") {
      throw new Error(`refusing to update golden file ${file}: set GT_GOLDEN_REASON to a non-empty reason`);
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, actual);
    return;
  }
  if (!existsSync(file)) {
    throw new Error(`golden file missing: ${file} (create it with GT_GOLDEN_UPDATE=1 and GT_GOLDEN_REASON)`);
  }
  strictEqual(actual, readFileSync(file, "utf8"), `golden mismatch: ${file}`);
}
