// Breaks each rule on purpose and shows that its check fails: node experiments/agent-docs/prove-checks.mjs
// Each file is put back as it was. The lint rules prove themselves in v2/scripts/test/lint-boundary.test.ts.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const v2 = join(repo, "v2");

const PLAIN = "apps/web/test/design/plain.test.ts";
const REPO = "scripts/test/repo.test.ts";
const RULES = "packages/viewmodels/test/rules.test.ts";
const REPORT = "packages/importers/test/report-issues.test.ts";
const FIXTURES = "pnpm lint:fixtures";

const add = (text) => (s) => s + text;
const swap = (from, to) => (s) => {
  if (!s.includes(from)) throw new Error(`"${from}" is not there to break`);
  return s.replace(from, to);
};

/** What is broken, where, how, and the check that must fail. */
const cases = [
  ["a soft shadow", "v2/apps/web/src/parts/parts.css", add("\n.x { box-shadow: 0 4px 12px #000; }\n"), PLAIN, "soft shadows"],
  ["a third gradient", "v2/apps/web/src/parts/parts.css", add("\n.x { background: radial-gradient(red, blue); }\n"), PLAIN, "gradients"],
  ["a second animation", "v2/apps/web/src/parts/parts.css", add("\n@keyframes pulse { to { opacity: 0; } }\n"), PLAIN, "animation"],
  ["a control that lifts on hover", "v2/apps/web/src/parts/parts.css", add("\n.x:hover { transform: translateY(-2px); }\n"), PLAIN, "animation"],
  ["an emoji", "v2/apps/web/src/parts/parts.css", add('\n.x::before { content: "\u{1F3B8}"; }\n'), PLAIN, "emoji"],
  ["a range for alphaTab's version", "v2/packages/importers/package.json", swap('"@coderline/alphatab": "', '"@coderline/alphatab": "^'), REPO, "pinned"],
  ["a dead link in a doc", "README.md", add("\n[gone](docs/not-there.md)\n"), REPO, "relative link"],
  ["a doc that names no real script", "README.md", add("\n`pnpm verfy`\n"), REPO, "pnpm script"],
  ["a package left out of the README", "README.md", (s) => s.replace(/^\| `lens` \|.*\n/m, ""), REPO, "table of packages"],
  ["bends that change side at another string", "v2/packages/lens/src/frame/constants.ts", swap("LAST_STRING_BENDING_DOWN = 3", "LAST_STRING_BENDING_DOWN = 4"), RULES, "change side"],
  ["a faster vibrato", "v2/packages/lens/src/frame/constants.ts", swap("slight: 5.5", "slight: 6"), RULES, "5.5 Hz"],
  ["a form grid for 33 bars", "v2/packages/viewmodels/src/constants.ts", swap("FORM_GRID_MAX_BARS = 32", "FORM_GRID_MAX_BARS = 33"), RULES, "form grid"],
  ["a ghost note drawn as any other", "v2/packages/viewmodels/src/markers.ts", swap('if (a.flags.ghost) return "bracket";', ""), RULES, "ghost note"],
  ["whammy points dropped in silence", "v2/packages/importers/src/report.ts", swap("fact.whammyBar !== undefined", "false"), REPORT, "whammy"],
  ["an open-string bend not warned of", "v2/packages/importers/src/report.ts", swap("of fact.openStringBends)", "of [] as number[])"), REPORT, "open string"],
  ["a fixture with no derivation", "v2/fixtures/tap/derivation.md", null, FIXTURES, "missing derivation.md"],
];

const run = (check, name) =>
  check === FIXTURES
    ? spawnSync("pnpm", ["lint:fixtures"], { cwd: v2, encoding: "utf8" })
    : spawnSync("pnpm", ["exec", "vitest", "run", check, "-t", name], { cwd: v2, encoding: "utf8" });

let bad = 0;
const say = (ok, line) => {
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "BAD "} ${line}`);
};

for (const check of new Set(cases.map((c) => c[3]))) say(run(check, "").status === 0, `passes on the code as it is: ${check}`);
for (const [what, path, change, check, name] of cases) {
  const file = join(repo, path);
  const before = readFileSync(file, "utf8");
  const aside = join(repo, "v2/node_modules/.prove-checks/aside");
  try {
    if (change === null) {
      mkdirSync(dirname(aside), { recursive: true });
      renameSync(file, aside);
    } else {
      const after = change(before);
      if (after === before) throw new Error(`nothing changed in ${path}`);
      writeFileSync(file, after);
    }
    const { status, stdout, stderr } = run(check, name);
    const out = stdout + stderr;
    // A run that found no such test, or could not start, proves nothing.
    const real = check === FIXTURES ? out.includes(name) : /Tests\s+\d+ failed/.test(out);
    say(status !== 0 && real, `fails on ${what}: ${check} (${name})`);
  } finally {
    writeFileSync(file, before);
    rmSync(dirname(aside), { recursive: true, force: true });
  }
}
process.exitCode = bad === 0 ? 0 : 1;
