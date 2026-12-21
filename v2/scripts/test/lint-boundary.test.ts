import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const v2 = fileURLToPath(new URL("../../", import.meta.url));
const eslint = new ESLint({ cwd: v2 });

/** True when a file at `path` (under apps/web/src) may import `specifier`. */
async function allows(path: string, specifier: string): Promise<boolean> {
  const [result] = await eslint.lintText(`import * as x from "${specifier}";\nexport const y = x;\n`, {
    filePath: `${v2}apps/web/src/${path}`,
  });
  if (result === undefined) throw new Error(`${path} is not linted`);
  return !result.messages.some((m) => m.ruleId === "no-restricted-imports");
}

/** [file, what it may import, what it may not]. */
const RULES: [string, string[], string[]][] = [
  [
    "session/x.ts",
    [
      "@gt/contracts", "@gt/viewmodels", "@gt/persistence", "@gt/practice", "@gt/theory", "@gt/fretboard", "@gt/timeline",
      "@gt/lens", "@gt/generators", "../transport", "../audio",
    ],
    ["@gt/score", "@gt/testkit", "tonal", "@coderline/alphatab", "../../../../packages/theory/src/index"],
  ],
  [
    "screens/play/x.tsx",
    ["@gt/contracts", "@gt/viewmodels", "react", "../../design", "../../neck", "../../parts", "../../session", "./Ribbon"],
    [
      "@gt/theory", "@gt/fretboard", "@gt/timeline", "@gt/lens", "@gt/generators", "@gt/practice", "@gt/persistence", "@gt/audioplan",
      "@gt/importers", "@gt/score", "@gt/testkit", "../../transport", "../../audio", "../../harness", "../../reference", "../../app/router",
      "../../shell", "../../session/session", "../explore", "../../../../../packages/theory/src/index",
    ],
  ],
  [
    "shell/x.tsx",
    ["@gt/contracts", "@gt/viewmodels", "../design", "../neck", "../parts", "../session"],
    ["@gt/theory", "@gt/persistence", "../transport", "../audio", "../harness", "../screens/play", "../session/browser"],
  ],
  [
    "parts/x.tsx",
    ["@gt/contracts", "@gt/viewmodels", "../design", "../neck"],
    ["@gt/theory", "@gt/persistence", "../transport", "../audio", "../session", "../screens/play", "../shell", "../harness"],
  ],
  ["transport/x.ts", ["@gt/timeline", "@gt/lens", "../audio"], ["@gt/theory", "@gt/fretboard"]],
  ["harness/x.ts", ["@gt/viewmodels", "../transport", "../session/host/importHost"], ["@gt/theory", "@gt/fretboard"]],
];

describe("what each folder of apps/web/src may import", () => {
  it.each(RULES)("%s", async (path, allowed, banned) => {
    const wrong: string[] = [];
    for (const s of allowed) if (!(await allows(path, s))) wrong.push(`${s} is refused`);
    for (const s of banned) if (await allows(path, s)) wrong.push(`${s} is let through`);
    expect(wrong).toEqual([]);
  });
});
