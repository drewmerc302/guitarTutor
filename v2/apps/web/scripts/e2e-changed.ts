/**
 * `pnpm e2e:changed [--base <ref>] [--sizes | --push] [-- <playwright args>]`
 *
 * Runs only the browser specs for what changed since `--base` (default: where this branch left origin/master), counting
 * uncommitted and untracked files too. `--sizes` adds the size checks of each changed area. A file the area map
 * (scripts/e2e-areas.ts) cannot place runs all of `core`. The slow tests run only where their own code changed.
 * `--push` is what a push needs: the size checks, the specs that look at the whole app, and every test for a file the map
 * cannot place. Anything after `--` goes to Playwright, for example `-- --workers=2`.
 *
 * The tests start their own dev server on 5180 (playwright.config.ts), beside any dev server open on 5174. Two runs
 * at once, from any checkout, take turns (../../scripts/locked.ts).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isMatrix, specsFor } from "./e2e-areas";

const web = fileURLToPath(new URL("..", import.meta.url));
const git = (...args: string[]): string => execFileSync("git", args, { cwd: web, encoding: "utf8" }).trim();

const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const own = dash === -1 ? argv : argv.slice(0, dash);
const passOn = dash === -1 ? [] : argv.slice(dash + 1);
const sizes = own.includes("--sizes");
const push = own.includes("--push");
const baseAt = own.indexOf("--base");
const asked = baseAt === -1 ? undefined : own[baseAt + 1];

const base = asked ?? (() => {
  try {
    return git("merge-base", "HEAD", "origin/master");
  } catch {
    return "HEAD";
  }
})();

// Paths from git are relative to the repository; the map wants them relative to apps/web.
const top = git("rev-parse", "--show-toplevel");
const prefix = `${web.slice(top.length + 1).replace(/\/$/, "")}/`;
const fromRepo = (p: string): string => (p.startsWith(prefix) ? p.slice(prefix.length) : `../../${p.replace(/^v2\//, "")}`);
const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");
// Only v2 matters to the app. Untracked files count only inside apps/web: a checkout can hold untracked notes and
// stale build output elsewhere that no test reads.
const v2 = fileURLToPath(new URL("../../..", import.meta.url));
const changed = [
  ...new Set([
    ...lines(git("diff", "--name-only", base, "--", v2)),
    ...lines(git("ls-files", "--others", "--exclude-standard", "--full-name", "--", web)),
  ]),
].map(fromRepo);

const specs = readdirSync(`${web}e2e`).filter((f) => f.endsWith(".spec.ts"));
const plan = specsFor(changed, specs, { sizes, push });

console.log(`Changed since ${base.slice(0, 9)}: ${changed.length} file(s).`);
if (!plan.all && plan.specs.length === 0) {
  console.log("No browser spec covers these changes. Nothing to run.");
  process.exit(0);
}
const everything = plan.all && push;
const projects = everything ? [] : ["core", ...(plan.specs.some(isMatrix) ? ["matrix"] : []), ...(plan.slow ? ["slow"] : [])].map((p) => `--project=${p}`);
const args = ["playwright", "test", ...projects, ...plan.specs.map((s) => `e2e/${s}`), ...(push ? ["--forbid-only"] : []), ...passOn];
console.log(plan.all ? `${plan.unplaced ?? "A file"} is outside the area map: running ${everything ? "every test" : "all of core"}.` : `Running: ${plan.specs.join(", ")}${plan.slow ? ", with their slow tests" : ""}`);
// Under the lock every test run on this machine shares.
const result = spawnSync("npx", ["tsx", "../../scripts/locked.ts", ...args], { cwd: web, stdio: "inherit" });
process.exit(result.status ?? 1);
