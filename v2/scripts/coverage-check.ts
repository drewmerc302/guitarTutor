// Gate E coverage check: line >= 90% and branch >= 85% per engine package.
// Reads coverage/coverage-summary.json written by `vitest run --coverage`
// and aggregates the per-file totals by package.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface Totals {
  total: number;
  covered: number;
}
interface FileSummary {
  lines: Totals;
  branches: Totals;
}

const GATED = ["theory", "fretboard", "score", "timeline", "lens", "generators"] as const;
const MIN_LINES = 90;
const MIN_BRANCHES = 85;

const summaryPath = fileURLToPath(new URL("../coverage/coverage-summary.json", import.meta.url));
const summary = JSON.parse(readFileSync(summaryPath, "utf8")) as Record<string, FileSummary>;

const byPackage = new Map<string, { lines: Totals; branches: Totals; files: number }>();
for (const [file, s] of Object.entries(summary)) {
  if (file === "total") continue;
  const m = /\/packages\/([^/]+)\/src\//.exec(file);
  if (!m?.[1]) continue;
  const agg = byPackage.get(m[1]) ?? {
    lines: { total: 0, covered: 0 },
    branches: { total: 0, covered: 0 },
    files: 0,
  };
  agg.lines.total += s.lines.total;
  agg.lines.covered += s.lines.covered;
  agg.branches.total += s.branches.total;
  agg.branches.covered += s.branches.covered;
  agg.files += 1;
  byPackage.set(m[1], agg);
}

const pct = (t: Totals): number => (t.total === 0 ? 100 : (100 * t.covered) / t.total);
let failed = false;
console.log("package      files  lines%  branches%  gate");
for (const [name, agg] of [...byPackage.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const gated = (GATED as readonly string[]).includes(name);
  const l = pct(agg.lines);
  const b = pct(agg.branches);
  const ok = !gated || (l >= MIN_LINES && b >= MIN_BRANCHES);
  if (!ok) failed = true;
  const verdict = gated ? (ok ? "PASS" : "FAIL") : "-";
  console.log(
    `${name.padEnd(12)} ${String(agg.files).padStart(5)}  ${l.toFixed(2).padStart(6)}  ${b.toFixed(2).padStart(9)}  ${verdict}`,
  );
}
for (const name of GATED) {
  if (!byPackage.has(name)) {
    console.log(`${name.padEnd(12)}     0       -          -  FAIL (no files)`);
    failed = true;
  }
}
console.log(`thresholds: lines >= ${MIN_LINES}%, branches >= ${MIN_BRANCHES}% for ${GATED.join(", ")}`);
process.exitCode = failed ? 1 : 0;
