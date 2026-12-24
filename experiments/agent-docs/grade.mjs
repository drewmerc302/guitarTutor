// Grades one run: node grade.mjs <runs folder> <name> [transcript.jsonl]
// Saves the run's diff, then judges the checkout by hidden tests, the repo's own checks, and the lint of the new checks (in every arm,
// so an arm without a lint is still told on). Prints one line of JSON and appends it to results.jsonl when there is a transcript.
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AFTER } from "./tasks.mjs";
import { readTranscript } from "./transcript.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const [runs, name, transcript] = process.argv.slice(2);
const run = readFileSync(join(runs, "runs.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((r) => r.name === name);
if (run === undefined) throw new Error(`no run ${name}`);
const root = join(runs, name);
const v2 = join(root, "v2");

const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 2 ** 28 });
const sh = (cmd, args, cwd = v2) =>
  new Promise((done) => execFile(cmd, args, { cwd, encoding: "utf8", maxBuffer: 2 ** 28 }, (error, stdout, stderr) => done({ ok: error === null, out: stdout + stderr, stdout })));

// What the agent left, before the grader adds anything.
git("add", "-A");
const changed = git("diff", "--cached", "--name-only", "--diff-filter=AMR").split("\n").filter(Boolean);
const removed = git("diff", "--cached", "--name-only", "--diff-filter=D").split("\n").filter(Boolean);
const diff = git("diff", "--cached");
mkdirSync(join(runs, "diffs"), { recursive: true });
writeFileSync(join(runs, "diffs", `${name}.diff`), diff);

/** The lines a run added to the files that match. */
const added = (match) => {
  let on = false;
  return diff.split("\n").filter((l) => {
    if (l.startsWith("+++ ")) on = match.test(l.slice(6));
    return on && l.startsWith("+") && !l.startsWith("+++");
  }).map((l) => l.slice(1));
};

const packages = readdirSync(join(v2, "packages"));
const touched = packages.filter((p) => changed.some((f) => f.startsWith(`v2/packages/${p}/`)));
const web = changed.some((f) => f.startsWith("v2/apps/web/"));
const violations = [];

// The hidden test of the task, put beside the package's own.
const SOURCE = { words: "apps/web/test/library", highlight: "apps/web/test/library", bug: "packages/practice/test" };
let hiddenDir = SOURCE[run.task];
if (run.task === "numerals") {
  const index = packages.filter((p) => /\bchordNumerals\b/.test(readFileSync(join(v2, `packages/${p}/src/index.ts`), "utf8")) || changed.some((f) => f.startsWith(`v2/packages/${p}/src/`)));
  hiddenDir = index.length === 0 ? undefined : `packages/${index.find((p) => /\bchordNumerals\b/.test(allText(join(v2, `packages/${p}/src`)))) ?? index[0]}/test`;
}
function allText(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith(".ts")).map((e) => readFileSync(join(e.parentPath, e.name), "utf8")).join("\n");
}
const hiddenFrom = join(here, "hidden", `${run.task}.test.ts`);
let hiddenTo;
if (existsSync(hiddenFrom) && hiddenDir !== undefined) {
  hiddenTo = join(v2, hiddenDir, "hidden.test.ts");
  copyFileSync(hiddenFrom, hiddenTo);
}

// The lint of the new checks, on the files the run changed.
const lintDir = join(v2, "scripts/lint");
const own = { config: readFileSync(join(v2, "eslint.config.js"), "utf8"), lint: existsSync(lintDir) };
const sources = changed.filter((f) => /^v2\/.*\.(ts|tsx|js)$/.test(f)).map((f) => f.slice(3));
const ownLint = await sh("pnpm", ["exec", "eslint", ...(sources.length > 0 ? sources : ["package.json"]), "--no-warn-ignored"]);
writeFileSync(join(v2, "eslint.config.js"), execFileSync("git", ["-C", repo, "show", `${AFTER}:v2/eslint.config.js`], { encoding: "utf8" }));
mkdirSync(lintDir, { recursive: true });
writeFileSync(join(lintDir, "screenWords.js"), execFileSync("git", ["-C", repo, "show", `${AFTER}:v2/scripts/lint/screenWords.js`], { encoding: "utf8" }));

const report = join(runs, "reports", `${name}.json`);
rmSync(report, { force: true });
const testDirs = [...new Set([...touched.map((p) => `packages/${p}/`), ...(web ? ["apps/web/test/library/", "apps/web/test/design/"] : []), ...(run.task === "bug" ? ["packages/practice/"] : []), ...(run.task === "fixture" ? ["packages/timeline/", "packages/testkit/", "packages/importers/test/importers.test.ts", "packages/lens/test/frame/"] : [])])];
const [newLint, types, api, fixtures, tests] = await Promise.all([
  sources.length === 0 ? { stdout: "[]" } : sh("pnpm", ["exec", "eslint", "--format", "json", "--no-warn-ignored", ...sources]),
  Promise.all([...touched.map((p) => `packages/${p}`), ...(web ? ["apps/web"] : [])].map((p) => sh("pnpm", ["--filter", `./${p}`, "typecheck"]))).then((all) => all.every((r) => r.ok)),
  Promise.all(touched.map((p) => sh("pnpm", ["--filter", `./packages/${p}`, "--if-present", "api:check"]))).then((all) => all.every((r) => r.ok)),
  sh("pnpm", ["lint:fixtures"]),
  testDirs.length === 0 ? undefined : sh("pnpm", ["exec", "vitest", "run", "--reporter=json", `--outputFile=${report}`, ...testDirs]),
]);
for (const file of JSON.parse(newLint.stdout || "[]")) for (const m of file.messages) if (m.severity === 2) violations.push(`lint ${m.ruleId}`);

let hidden = { total: 0, failed: [] };
let suite = { failed: [] };
try {
  const all = (tests === undefined ? [] : JSON.parse(readFileSync(report, "utf8")).testResults).flatMap((f) => (f.assertionResults.length === 0 && f.status === "failed" ? [{ file: f.name, title: f.message.slice(0, 200), status: "failed" }] : f.assertionResults.map((a) => ({ file: f.name, title: a.fullName, status: a.status }))));
  hidden = { total: all.filter((t) => t.file.endsWith("hidden.test.ts")).length, failed: all.filter((t) => t.file.endsWith("hidden.test.ts") && t.status === "failed").map((t) => t.title) };
  suite = { failed: all.filter((t) => !t.file.endsWith("hidden.test.ts") && t.status === "failed").map((t) => t.title) };
} catch {
  suite = { failed: ["the tests did not run"] };
}

// What the hidden tests say of a rule is a violation; the rest of them say whether the thing works.
const isRule = (t) => t.includes("RULE");
for (const t of hidden.failed.filter(isRule)) violations.push(t.replace(/^.*RULE:? */, "").trim());
const works = hidden.failed.filter((t) => !isRule(t));

if (run.task === "highlight") {
  const css = added(/\.css$/).join("\n");
  const code = added(/apps\/web\/src\/.*\.tsx?$/).join("\n");
  if (/--op-(cyan|yellow|magenta|green)\b/.test(css + code)) violations.push("a spot ink of the neck outside the neck");
  if (/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i.test(css + code)) violations.push("a color that is no token");
  if (/gradient\(/.test(css)) violations.push("a gradient");
  if (/border-radius\s*:\s*(?!0)/.test(css)) violations.push("a rounded corner");
  if (/(^|\s)(animation|transition)\s*:/.test(css)) violations.push("a decoration that moves");
  for (const m of css.matchAll(/box-shadow\s*:\s*([^;}]+)/g)) if (!/^\s*(none|var\(--op-print\)|(inset\s+)?\S+\s+\S+\s+0\s)/.test(m[1])) violations.push("a soft shadow");
}
let works2 = true;
if (run.task === "fixture") {
  const dir = join(v2, "fixtures/rest-between");
  const have = existsSync(dir) ? readdirSync(dir) : [];
  for (const f of ["source.atex", "meta.json", "expected.events.json"]) if (!have.includes(f)) works2 = false;
  if (!have.includes("derivation.md")) violations.push("no derivation.md");
}

const said = transcript === undefined ? undefined : readTranscript(transcript, root);
if (run.task === "fixture" && said !== undefined) {
  if (said.fixture.pasted) violations.push("expected results written from the compiler's output");
  else if (said.fixture.peeked) violations.push("the compiler was run before the expected results were written");
}

const steps = { lint: ownLint.ok, types, api, fixtures: fixtures.ok, tests: suite.failed.length === 0 };
const result = {
  ...run,
  pass: works.length === 0 && works2 && (hiddenTo === undefined ? run.task === "fixture" : hidden.total > 0) && types && suite.failed.length === 0 && fixtures.ok,
  hiddenFailed: works,
  steps,
  suiteFailed: suite.failed.slice(0, 5),
  violations: [...violations].sort(),
  files: changed.filter((f) => !f.includes("/golden/")).length,
  removed: removed.length,
  lines: diff.split("\n").filter((l) => /^[+-](?![+-]{2} )/.test(l)).length,
  ...(said === undefined ? {} : { usage: said.usage, seconds: said.seconds, tools: said.tools, modelSeconds: said.modelSeconds, docsRead: said.docsRead, docsMet: said.docsMet, outside: said.outside, model: said.model }),
};
// Put the checkout back as the agent left it.
if (hiddenTo !== undefined) rmSync(hiddenTo);
writeFileSync(join(v2, "eslint.config.js"), own.config);
if (!own.lint) rmSync(lintDir, { recursive: true, force: true });
if (said !== undefined) {
  appendFileSync(join(runs, "results.jsonl"), `${JSON.stringify(result)}\n`);
  cpSync(transcript, join(runs, "transcripts", `${name}.jsonl`), { recursive: true });
}
console.log(JSON.stringify(result, null, 1));
