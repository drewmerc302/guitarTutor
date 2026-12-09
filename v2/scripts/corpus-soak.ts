// WP-35: corpus soak through our own importer, compiler and frameAt.
// `GT_CORPUS_DIR=<folder> pnpm --dir v2 soak`. The corpus is read-only; the
// report (docs/overnight-gates/corpus-soak.md) holds aggregates only.
// Exit codes: 0 pass, 1 a pass criterion failed, 2 BLOCKED (no report written).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { aggregate, evaluate, resolveCorpusDir, scrubMessage, type FileResult } from "./corpus-soak/aggregate.js";
import { renderBlocked, renderReport } from "./corpus-soak/report.js";
import { soakFile } from "./corpus-soak/run.js";

const EXTENSIONS = new Set(["gp3", "gp4", "gp5", "gpx", "gp"]);
const REPORT = fileURLToPath(new URL("../../docs/overnight-gates/corpus-soak.md", import.meta.url));

function walk(dir: string, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && EXTENSIONS.has(extname(e.name).slice(1).toLowerCase())) out.push(p);
  }
}

function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

const corpus = resolveCorpusDir(process.env, isDirectory);
if (corpus.kind === "blocked") {
  console.log(renderBlocked(corpus.reason));
  process.exit(2);
}

// Diagnostic only: GT_SOAK_MAX_BYTES raises the importer's size cap (default
// 20 MB, 03 section 5) to show which failures are the cap alone. The committed
// report is always produced with the default cap.
const overrideText = process.env["GT_SOAK_MAX_BYTES"];
const maxBytesOverride = overrideText === undefined || overrideText === "" ? undefined : Number(overrideText);
if (maxBytesOverride !== undefined) console.log(`size cap override: ${maxBytesOverride} bytes (diagnostic run)`);

const files: string[] = [];
walk(corpus.dir, files);
files.sort();

const started = performance.now();
const results: FileResult[] = [];
const secrets = new Set<string>();
for (const file of files) {
  const format = extname(file).slice(1).toLowerCase();
  const name = basename(file);
  secrets.add(name);
  secrets.add(basename(file, extname(file)));
  let result: FileResult;
  try {
    result = soakFile(new Uint8Array(readFileSync(file)), format, maxBytesOverride);
  } catch (err) {
    const e = err instanceof Error ? err : new Error(String(err));
    result = {
      format,
      parsed: false,
      failure: { stage: "import", cause: "read-error" },
      exception: { stage: "read", errorClass: e.constructor.name, message: scrubMessage(e.message, [name]) },
      bendGuard: false,
      bendPeaksQt: [],
      bendDips: 0,
      overlaps: 0,
      frameThrows: 0,
      framesRun: 0,
      ms: 0,
    };
  }
  results.push(result);
}
const totalMs = performance.now() - started;

const agg = aggregate(results, [...secrets]);
const criteria = evaluate(agg);
const text = renderReport(agg, criteria, {
  node: process.version,
  date: new Date().toISOString().slice(0, 10),
  totalMs,
});
mkdirSync(fileURLToPath(new URL("../../docs/overnight-gates/", import.meta.url)), { recursive: true });
writeFileSync(REPORT, text);

for (const c of criteria) console.log(`${c.pass ? "PASS" : "FAIL"} ${c.title}: ${c.detail}`);
process.exit(criteria.every((c) => c.pass) ? 0 : 1);
