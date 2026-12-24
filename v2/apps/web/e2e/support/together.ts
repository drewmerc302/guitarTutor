import { test } from "@playwright/test";

/** What is checked, and the check. */
export type Check = readonly [what: string, run: () => Promise<void>];

/**
 * Several checks of one page, opened once: opening the app takes longer than most of them. Each is a step of its own,
 * and all of them run even when one fails, so that one run names everything that is wrong. A check leaves the page as
 * it found it, or goes last.
 */
export async function together(checks: readonly Check[]): Promise<void> {
  const failed: string[] = [];
  for (const [what, run] of checks) {
    try {
      await test.step(what, run);
    } catch (e) {
      failed.push(`${what}\n${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    }
  }
  if (failed.length > 0) throw new Error(`${String(failed.length)} of ${String(checks.length)} checks failed:\n\n${failed.join("\n\n")}`);
}
