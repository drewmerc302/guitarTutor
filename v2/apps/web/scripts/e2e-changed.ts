/**
 * `pnpm e2e:changed [--base <ref>] [--sizes] [-- <playwright args>]`
 *
 * Runs only the browser specs for what changed since `--base` (default: where this branch left v2-ui), counting
 * uncommitted and untracked files too. `--sizes` adds the size checks of each changed area. A file the area map
 * (scripts/e2e-areas.ts) cannot place runs every spec outside the size matrix. Anything after `--` goes to
 * Playwright, for example `-- --workers=2`.
 *
 * In the main checkout, leave GT_E2E_PORT unset while the LAN dev server runs on 5174: the tests then use that
 * server. Vite refuses a second dev server for the same folder, so a run on another port only works in another
 * worktree.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { specsFor } from "./e2e-areas";

const web = fileURLToPath(new URL("..", import.meta.url));
const git = (...args: string[]): string => execFileSync("git", args, { cwd: web, encoding: "utf8" }).trim();

const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const own = dash === -1 ? argv : argv.slice(0, dash);
const passOn = dash === -1 ? [] : argv.slice(dash + 1);
const sizes = own.includes("--sizes");
const baseAt = own.indexOf("--base");
const asked = baseAt === -1 ? undefined : own[baseAt + 1];

const base = asked ?? (() => {
  try {
    return git("merge-base", "HEAD", "v2-ui");
  } catch {
    return "HEAD";
  }
})();

// Paths from git are relative to the repository; the map wants them relative to apps/web.
const top = git("rev-parse", "--show-toplevel");
const prefix = `${web.slice(top.length + 1).replace(/\/$/, "")}/`;
const fromRepo = (p: string): string => (p.startsWith(prefix) ? p.slice(prefix.length) : `../../${p.replace(/^v2\//, "")}`);
const lines = (s: string): string[] => s.split("\n").filter((l) => l !== "");
const changed = [
  ...new Set([
    ...lines(git("diff", "--name-only", base, "--", top)),
    ...lines(git("ls-files", "--others", "--exclude-standard", "--full-name", top)),
  ]),
].map(fromRepo);

const specs = readdirSync(`${web}e2e`).filter((f) => f.endsWith(".spec.ts"));
const plan = specsFor(changed, specs, { sizes });

console.log(`Changed since ${base.slice(0, 9)}: ${changed.length} file(s).`);
if (!plan.all && plan.specs.length === 0) {
  console.log("No browser spec covers these changes. Nothing to run.");
  process.exit(0);
}
const args = plan.all ? ["playwright", "test", "--project=core", ...passOn] : ["playwright", "test", ...plan.specs.map((s) => `e2e/${s}`), ...passOn];
console.log(plan.all ? "A change outside the area map: running every spec outside the size matrix." : `Running: ${plan.specs.join(", ")}`);
const result = spawnSync("npx", args, { cwd: web, stdio: "inherit" });
process.exit(result.status ?? 1);
