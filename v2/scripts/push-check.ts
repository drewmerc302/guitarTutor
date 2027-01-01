/**
 * `pnpm push:check [--full] [commit]`
 *
 * Tests a commit (default: the last one here) in a checkout of its own, so that work in this one goes on meanwhile: a
 * browser test run is spoiled by an edit to the files it serves.
 *
 * Without `--full`, what a push needs: types, package APIs, lint, all unit tests, and the browser tests for what changed
 * since `origin/master` (`e2e:changed --push`). With `--full`, every other browser test: run it right after the push.
 * Where only docs changed since then (docs-only.ts), a push needs just the test that reads them.
 *
 * Each browser test that passes is written down for its commit (apps/web/scripts/passed.ts), in the git folder of the
 * other checkout. `--full` runs the ones that are not there: all of them when nothing ran before, and after a run that
 * failed or was stopped only what is left. Docs change none of them, so a commit of docs takes over what passed on the
 * commit before it. `pnpm e2e:all` always runs every one.
 *
 * The other checkout is `<main checkout>-tests` (GT_TEST_COPY names another). It is made on the first run and kept, and
 * nothing is ever edited there. The lock every heavy run shares (scripts/locked.ts) is held from before the checkout
 * changes commit until the last test, so two of these take turns.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { docsOnly } from "./docs-only";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const git = (cwd: string, ...args: string[]): string => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

const args = process.argv.slice(2);
const full = args.includes("--full");
const commit = git(repo, "rev-parse", "--verify", `${args.find((a) => !a.startsWith("--")) ?? "HEAD"}^{commit}`);
const copy = process.env.GT_TEST_COPY ?? `${dirname(git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir"))}-tests`;

const began = Date.now();
const since = (from: number): string => `${((Date.now() - from) / 60_000).toFixed(1)} min`;

/** Runs one step in the copy, and ends here if it fails. */
function step(name: string, command: string, ...rest: string[]): void {
  const start = Date.now();
  console.log(`\n== ${name}`);
  const { status } = spawnSync(command, rest, { cwd: `${copy}/v2`, stdio: "inherit", env: { ...process.env, GT_PASSED: passed } });
  if (status !== 0) {
    console.error(`\nNOT READY: ${name} failed for ${commit.slice(0, 8)}, after ${since(began)}.`);
    process.exit(1);
  }
  console.log(`== ${name}: passed, ${since(start)}`);
}

if (!existsSync(copy)) git(repo, "worktree", "add", "--detach", copy, commit);
const edited = git(copy, "status", "--porcelain");
if (edited !== "") {
  console.error(`${copy} is for tests only, but holds changes. Look at them, then remove them:\n${edited}`);
  process.exit(2);
}
git(copy, "checkout", "--detach", "--quiet", commit);
console.log(`Testing ${git(copy, "log", "-1", "--format=%h %s")}\nin ${copy}`);

// Without renames: a file moved into docs/ is also one gone from where it was.
const base = git(copy, "merge-base", commit, "origin/master");
const docs = docsOnly(git(copy, "diff", "--name-only", "--no-renames", base, commit).split("\n"));

// What has passed on this commit; the lists of other commits are of no more use.
const lists = git(copy, "rev-parse", "--path-format=absolute", "--git-path", "gt-passed");
const passed = join(lists, `${commit}.txt`);
mkdirSync(lists, { recursive: true });
const earlier = join(lists, `${base}.txt`);
if (docs && existsSync(earlier) && !existsSync(passed)) renameSync(earlier, passed);
for (const name of readdirSync(lists)) if (join(lists, name) !== passed) rmSync(join(lists, name));

step("Packages", "pnpm", "install", "--frozen-lockfile", "--prefer-offline");
if (full) {
  const before = existsSync(passed) ? new Set(readFileSync(passed, "utf8").split("\n").filter((l) => l !== "")).size : 0;
  if (before === 0) step("Every browser test", "pnpm", "e2e:all");
  else step(`Every browser test but the ${String(before)} that passed on this commit before`, "pnpm", "e2e:all", `--test-list-invert=${passed}`);
} else if (docs) {
  // Not `pnpm test`, which passes where it finds no test.
  step("Only docs changed: the test that reads them", "pnpm", "exec", "vitest", "run", "--project", "scripts", "repo.test");
} else {
  step("Types, package APIs, lint and unit tests", "pnpm", "verify");
  step("Browser tests for what changed", "pnpm", "e2e:changed", "--push");
}
console.log(`\nREADY: ${commit.slice(0, 8)} passed, in ${since(began)}.`);
