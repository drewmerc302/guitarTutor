// Makes the folder one run works in, and prints its prompt's path:
//   node make-checkout.mjs <runs folder> <arm> <task> <repeat>
// The folder has an opaque name, one commit and no history, so what an arm lacks is not in it. runs.jsonl maps names to runs.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AFTER, ARMS, BEFORE, TASKS, noDocs, promptFor } from "./tasks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const [runs, arm, task, repeat] = process.argv.slice(2);
if (runs === undefined || ARMS[arm] === undefined || TASKS[task] === undefined || repeat === undefined) throw new Error("make-checkout.mjs <runs folder> <arm> <task> <repeat>");

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
/** The files of a commit, out of git's own archive. */
const unpack = (ref, into, paths = []) => {
  mkdirSync(into, { recursive: true });
  const tar = execFileSync("git", ["-C", repo, "archive", ref, ...paths], { maxBuffer: 2 ** 30 });
  execFileSync("tar", ["-x", "-C", into], { input: tar });
};

const NEW_TESTS = ["v2/scripts/lint", "v2/scripts/test/repo.test.ts", "v2/packages/viewmodels/test/rules.test.ts", "v2/packages/importers/test/report-issues.test.ts", "v2/apps/web/test/design/plain.test.ts"];
const OLD_CHECKS = ["v2/eslint.config.js", "v2/fixtures/lint.ts", "v2/scripts/test/lint-boundary.test.ts", "v2/package.json"];
const OLD_DOCS = ["README.md", "docs", "v2/fixtures/README.md", "v2/fixtures/real/README.md", "v2/packages/pdftab/README.md"];

// The packages are installed once. A run gets its own links to them and shares the store behind the links, which holds nothing of the repo.
const modules = join(runs, "modules");
const store = join(runs, "store");
if (!existsSync(store)) {
  rmSync(modules, { recursive: true, force: true });
  unpack(AFTER, modules, ["v2"]);
  sh("pnpm", ["install", "--offline", "--frozen-lockfile", "--silent"], join(modules, "v2"));
  renameSync(join(modules, "v2/node_modules/.pnpm"), store);
  symlinkSync(store, join(modules, "v2/node_modules/.pnpm"));
}

const name = `gt-${createHash("sha256").update(`${arm} ${task} ${repeat} ${String(Date.now())}`).digest("hex").slice(0, 8)}`;
const dir = join(runs, name);
const { checks, docs, comments } = ARMS[arm];
unpack(AFTER, dir);
rmSync(join(dir, "experiments"), { recursive: true, force: true });
if (checks === "old") {
  for (const path of NEW_TESTS) rmSync(join(dir, path), { recursive: true, force: true });
  unpack(BEFORE, dir, OLD_CHECKS);
}
if (docs === "old") {
  rmSync(join(dir, "docs"), { recursive: true, force: true });
  unpack(BEFORE, dir, OLD_DOCS);
}
if (docs === "none") noDocs(dir);
for (const path of ["v2", "v2/packages/importers", "v2/packages/pdftab", "v2/apps/web"])
  cpSync(join(modules, path, "node_modules"), join(dir, path, "node_modules"), { recursive: true, verbatimSymlinks: true });
TASKS[task].setup?.(dir);
sh("git", ["init", "-q", "-b", "main"], dir);
if (!comments) {
  sh("git", ["add", "-A"], dir);
  sh("node", [join(here, "strip-comments.mjs"), dir]);
}
sh("git", ["add", "-A"], dir);
sh("git", ["-c", "user.name=dev", "-c", "user.email=dev@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "Initial"], dir);

const design = sh("git", ["-C", repo, "show", `${AFTER}:docs/design.md`]);
const prompt = join(runs, "prompts", `${name}.md`);
mkdirSync(dirname(prompt), { recursive: true });
writeFileSync(prompt, promptFor(task, arm, dir, design));
appendFileSync(join(runs, "runs.jsonl"), `${JSON.stringify({ name, arm, task, repeat: Number(repeat) })}\n`);
console.log(name, readFileSync(prompt, "utf8").length);
