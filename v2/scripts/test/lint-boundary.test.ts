import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const v2 = fileURLToPath(new URL("../../", import.meta.url));
const eslint = new ESLint({ cwd: v2 });

/** The rules that a file at `path` (under v2) breaks when it holds `code`. */
async function broken(path: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: `${v2}${path}` });
  if (result === undefined) throw new Error(`${path} is not linted`);
  return result.messages.map((m) => m.ruleId);
}

/** True when a file at `path` (under apps/web/src, or under v2 for a package) may import `specifier`. */
async function allows(path: string, specifier: string): Promise<boolean> {
  const file = path.startsWith("packages/") ? path : `apps/web/src/${path}`;
  return !(await broken(file, `import * as x from "${specifier}";\nexport const y = x;\n`)).includes("no-restricted-imports");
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

/** The layers of the engine: [file, what it may import, what it may not]. */
const LAYER_RULES: [string, string[], string[]][] = [
  ["packages/contracts/src/x.ts", ["./notes"], ["@gt/theory", "@gt/testkit"]],
  ["packages/theory/src/x.ts", ["@gt/contracts", "../notes"], ["@gt/fretboard", "@gt/viewmodels", "../../../fretboard/src/index", "node:fs", "tonal"]],
  ["packages/score/src/x.ts", ["@gt/contracts", "@gt/fretboard"], ["@gt/timeline", "@gt/importers", "@coderline/alphatab"]],
  ["packages/importers/src/x.ts", ["@gt/score", "@coderline/alphatab"], ["@gt/timeline", "@gt/pdftab"]],
  ["packages/lens/src/frame/x.ts", ["@gt/fretboard", "../resolve/index"], ["@gt/timeline", "@gt/viewmodels", "../../../timeline/src/index"]],
  ["packages/viewmodels/src/x.ts", ["@gt/lens", "@gt/theory"], ["@gt/persistence", "@gt/importers"]],
  ["packages/pdftab/src/x.ts", ["./staves"], ["@gt/contracts", "@gt/importers"]],
];

describe("what each engine package may import", () => {
  it.each(LAYER_RULES)("%s", async (path, allowed, banned) => {
    const wrong: string[] = [];
    for (const s of allowed) if (!(await allows(path, s))) wrong.push(`${s} is refused`);
    for (const s of banned) if (await allows(path, s)) wrong.push(`${s} is let through`);
    expect(wrong).toEqual([]);
  });
});

describe("the words on the screen (gt/screen-words)", () => {
  const says = async (code: string): Promise<boolean> =>
    !(await broken("apps/web/src/screens/play/x.tsx", `export const X = (n: number) => (${code});\n`)).includes("gt/screen-words");

  it.each([
    "<p>Pick a lens</p>",
    "<p>{`${n} lenses saved`}</p>",
    '<p aria-label="Stage" />',
    "<p>Lower</p>",
    "<p>Your favourite scales</p>",
    '{ message: "The colour of the root" }',
    "<p>Played 20 Dec 2026</p>",
    "`Played December ${n}, not December 21`",
  ])("refuses %s", async (code) => {
    expect(await says(code)).toBe(false);
  });

  it.each([
    "<p>Shape on the neck</p>",
    "<p>Played 2026-12-20</p>",
    "<p>Dec</p>",
    "<p>Lower frets</p>",
    // Names of the code, which no one reads.
    '{ kind: "lens", state: "cancelled" }',
  ])("takes %s", async (code) => {
    expect(await says(code)).toBe(true);
  });
});

describe("property tests", () => {
  const seeded = async (args: string): Promise<boolean> =>
    !(await broken("packages/score/test/x.test.ts", `fc.assert(p${args});\n`)).includes("no-restricted-syntax");

  it("run with the shared seed and number of cases, or name their own", async () => {
    expect(await seeded("")).toBe(false);
    expect(await seeded(", { numRuns: 1000 }")).toBe(false);
    expect(await seeded(", fcParams")).toBe(true);
    expect(await seeded(", { ...fcParams, numRuns: 200 }")).toBe(true);
    expect(await seeded(", { numRuns: 1000, seed: 7 }")).toBe(true);
  });
});

describe("other rules of the source", () => {
  it.each([
    ["packages/theory/src/x.ts", 'export function f(): void { throw new Error("no such chord"); }', "no-restricted-syntax"],
    ["packages/theory/src/x.ts", "export const now = (): number => Date.now();", "no-restricted-properties"],
    ["apps/web/src/import/x.ts", "export const id = (): string => crypto.randomUUID();", "no-restricted-properties"],
    ["apps/web/src/screens/play/x.ts", "export const day = (d: Date): string => d.toLocaleDateString();", "no-restricted-properties"],
    ["apps/web/src/screens/play/x.ts", 'export const day = new Intl.DateTimeFormat("en-US");', "no-restricted-syntax"],
    ["apps/web/src/screens/play/x.ts", 'export const v = localStorage.getItem("x");', "no-restricted-globals"],
    ["apps/web/src/screens/explore/x.ts", "export const f = (c: { setCapo: (n: number) => void }): void => c.setCapo(2);", "no-restricted-syntax"],
  ])("%s refuses %s", async (path, code, rule) => {
    expect(await broken(path, `${code}\n`)).toContain(rule);
  });

  it("lets through what is meant to be there", async () => {
    expect(await broken("packages/theory/src/x.ts", 'export function f(): void { throw new Error("unreachable: every layer has one"); }\n')).toEqual([]);
    expect(await broken("apps/web/src/session/browser.ts", 'export const v = localStorage.getItem("x");\n')).toEqual([]);
    expect(await broken("apps/web/src/shell/x.ts", "export const f = (c: { setCapo: (n: number) => void }): void => c.setCapo(2);\n")).toEqual([]);
  });
});
