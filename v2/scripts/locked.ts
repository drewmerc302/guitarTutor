/**
 * `tsx scripts/locked.ts <command> [args]`
 *
 * Runs a heavy test command while holding a lock that every checkout on this machine shares, at low priority. A second
 * run says that it waits, and starts by itself when the first is over: two browser runs at once take every core, and
 * then tests time out that have nothing wrong with them (2026-12-24).
 *
 * The lock is the kernel's, held by a small process that lives as long as this one or the command: a run that is
 * stopped or crashes gives it back, and there is no stale lock file to clear. GT_TEST_LOCK_FILE names another file.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { userInfo } from "node:os";

/** Set for the command and all it starts: they run under this lock and do not take it again. */
export const HELD = "GT_TEST_LOCK_HELD";

const file = process.env.GT_TEST_LOCK_FILE ?? `/tmp/guitartutor-tests-${String(userInfo().uid)}.lock`;
const has = (tool: string): boolean => spawnSync("which", [tool], { stdio: "ignore" }).status === 0;

/** Says "held" once the lock is its own, then waits for the end of its input. */
const HOLD = ["sh", "-c", "echo held; exec cat"];

/** The process that holds the lock, once it does; `null` on a system with no tool for it. */
async function takeLock(): Promise<ChildProcess | null> {
  // macOS and BSD have lockf, Linux has flock.
  const tool = has("lockf") ? ["lockf", "-k", file] : has("flock") ? ["flock", file] : null;
  if (tool === null) {
    console.warn("No lockf or flock here: running without the shared test lock.");
    return null;
  }
  const [command = "", ...args] = [...tool, ...HOLD];
  // Its own group: Ctrl-C reaches the tests first, and the lock goes when they are over.
  const holder = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"], detached: true });
  const waiting = setTimeout(() => console.log("Another test run is going on this machine. Waiting for it to finish."), 1000);
  await new Promise<void>((resolve, reject) => {
    holder.once("error", reject);
    holder.once("exit", (code) => reject(new Error(`The test lock could not be taken (${file}, exit ${String(code)}).`)));
    holder.stdout?.once("data", () => resolve());
  }).finally(() => clearTimeout(waiting));
  return holder;
}

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error("Usage: tsx scripts/locked.ts <command> [args]");
  process.exit(2);
}

const holder = process.env[HELD] === undefined ? await takeLock() : null;
// The command gets a copy of the holder's input, so that the lock outlives this process if only this one is killed.
const run = spawn("nice", ["-n", "10", command, ...args], {
  stdio: ["inherit", "inherit", "inherit", ...(holder?.stdin ? [holder.stdin] : [])],
  env: { ...process.env, [HELD]: "1" },
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => run.kill(signal));
run.once("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
run.once("exit", (code, signal) => process.exit(code ?? (signal === null ? 1 : 130)));
