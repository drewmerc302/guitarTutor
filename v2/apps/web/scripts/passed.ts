/**
 * A Playwright reporter that writes down each test that passed, one a line, in the file GT_PASSED names. `pnpm
 * push:check` keeps one such file for a commit, so that its `--full` run leaves out what has passed on that commit
 * already (`--test-list-invert`). A test that failed, was skipped or never ran is not in it, and so runs.
 */
import { appendFileSync } from "node:fs";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** A test as `--test-list` reads it: "[core] › play.spec.ts › the loop › goes round". */
export function lineOf(titlePath: readonly string[]): string {
  const [, project = "", ...rest] = titlePath;
  return [`[${project}]`, ...rest].join(" › ");
}

export default class Passed implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    const file = process.env.GT_PASSED;
    // At once, not at the end: a run that is stopped keeps what it has done.
    if (file !== undefined && result.status === "passed" && test.expectedStatus === "passed") appendFileSync(file, `${lineOf(test.titlePath())}\n`);
  }

  printsToStdio(): boolean {
    return false;
  }
}
