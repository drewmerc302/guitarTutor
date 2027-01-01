import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { docsOnly } from "../docs-only";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string): string => readFileSync(join(repo, path), "utf8");
// "core.quotePath=false" and -z keep names with accents as they are.
const tracked = execFileSync("git", ["-C", repo, "ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter((f) => f !== "" && existsSync(join(repo, f)));
const manifest = (path: string): { dependencies?: Record<string, string>; scripts?: Record<string, string> } =>
  JSON.parse(read(path)) as { dependencies?: Record<string, string>; scripts?: Record<string, string> };

/** Made from this repo's own fixtures. Anything else that looks like a tab may be someone's. */
const OWN_TABS = ["v2/apps/web/test/library/support/files/drop-d-capo2.gp", "v2/apps/web/test/library/support/files/hammer-pull.gp"];

/** The tab files that are not known to be the repo's own. The two saves IM-10 waits for are the owner's to add. */
export const strangeTabs = (files: readonly string[]): string[] =>
  files.filter((f) => /\.(pdf|gp[345x]?|mxl)$/i.test(f) && !OWN_TABS.includes(f) && !/^v2\/fixtures\/real\/bends\.(gp5|gp)$/.test(f));

describe("what may be in the repository", () => {
  it("no PDF or Guitar Pro file but the repo's own", () => {
    expect(strangeTabs(tracked)).toEqual([]);
    expect(strangeTabs(["v2/fixtures/song.gp5", "a/Tab.PDF", "x.gpx"])).toHaveLength(3);
  });

  it("the file readers are pinned to one exact version: what they return is what the adapters were built on", () => {
    for (const [path, name] of [
      ["v2/packages/importers/package.json", "@coderline/alphatab"],
      ["v2/packages/pdftab/package.json", "pdfjs-dist"],
      ["v2/apps/web/package.json", "pdfjs-dist"],
    ] as const) {
      const { dependencies = {}, devDependencies = {} } = JSON.parse(read(path)) as Record<string, Record<string, string>>;
      expect(dependencies[name] ?? devDependencies[name], `${name} in ${path}`).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});

/** The relative links and images of a markdown file that lead nowhere. */
export function deadLinks(path: string, text: string, exists: (p: string) => boolean): string[] {
  const targets = [...text.matchAll(/\]\(([^)\s]+)\)|\bsrc="([^"]+)"/g)].map((m) => m[1] ?? m[2] ?? "");
  return targets
    .filter((t) => !/^([a-z]+:|#)/i.test(t))
    .map((t) => normalize(join(dirname(path), decodeURIComponent(t.replace(/#.*$/, "")))))
    .filter((t) => !exists(t));
}

/** The scripts a markdown file tells the reader to run with `pnpm` that no package.json has. */
export function deadScripts(text: string, scripts: ReadonlySet<string>): string[] {
  const OWN = new Set(["install", "exec", "add", "dlx", "run"]);
  // In code only (after a backtick, or first on a line): "pnpm is" in a sentence is no command.
  return [...text.matchAll(/(?:^|`)pnpm (?:--dir v2 )?(?:--filter \S+ )?([a-z][a-z0-9:-]*)/gm)]
    .map((m) => m[1] ?? "")
    .filter((s) => !OWN.has(s) && !scripts.has(s));
}

describe("a push of docs alone", () => {
  it("is the README and docs/, and nothing that another test reads", () => {
    expect(docsOnly(["README.md", "docs/TODO.md", "docs/screenshots/v2/hub.png"])).toBe(true);
    for (const other of ["v2/packages/lens/api/lens.api.md", "v2/apps/web/public/samples/LICENSES.md", "v2/fixtures/tap/derivation.md", "v2/package.json", "docs/build.ts"]) {
      expect(docsOnly(["README.md", other]), other).toBe(false);
    }
    // No change at all is no change of docs: the whole check runs.
    expect(docsOnly([])).toBe(false);
    expect(docsOnly([""])).toBe(false);
  });
});

describe("the docs say what is so", () => {
  const docs = tracked.filter((f) => f.endsWith(".md") && !f.startsWith("experiments/") && !f.endsWith(".api.md"));
  const scripts = new Set(
    tracked.filter((f) => /^v2\/((packages|apps)\/[^/]+\/)?package\.json$/.test(f)).flatMap((f) => Object.keys(manifest(f).scripts ?? {})),
  );

  it("every relative link leads to a file", () => {
    expect(docs.flatMap((f) => deadLinks(f, read(f), (p) => existsSync(join(repo, p))).map((l) => `${f}: ${l}`))).toEqual([]);
    expect(deadLinks("docs/a.md", "[x](b.md) [y](https://e.org) [z](#here)", () => false)).toEqual(["docs/b.md"]);
  });

  it("every pnpm script named exists", () => {
    expect(docs.flatMap((f) => deadScripts(read(f), scripts).map((s) => `${f}: pnpm ${s}`))).toEqual([]);
    expect(deadScripts("`pnpm verfy`, then `pnpm install`; pnpm is a tool", scripts)).toEqual(["verfy"]);
  });

  it("the README's table of packages is the packages", () => {
    const table = /\| Package \| What it does \|\n([\s\S]*?)\n\n/.exec(read("README.md"))?.[1] ?? "";
    const named = [...table.matchAll(/^\| `([a-z]+)` \|/gm)].map((m) => m[1]);
    const real = readdirSync(join(repo, "v2/packages"), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith("."));
    expect([...named].sort()).toEqual(real.map((e) => e.name).sort());
  });
});
