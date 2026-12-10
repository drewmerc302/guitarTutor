import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));
const dirs = (parent: string): string[] =>
  existsSync(`${root}${parent}`)
    ? readdirSync(`${root}${parent}`, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];

// Cross-package imports resolve straight to source; no build step needed.
const alias = Object.fromEntries(
  dirs("packages").map((d) => [
    `@gt/${d}`,
    fileURLToPath(new URL(`./packages/${d}/src/index.ts`, import.meta.url)),
  ]),
);

const project = (name: string, dir: string) => ({
  resolve: { alias },
  // 20 s, not Vitest's 5 s default: the fast-check property tests take 0.5-2 s
  // on an idle machine but exceed 5 s when the host is loaded (ledger J46).
  // The timeout guards against hangs; no budget assertion depends on it.
  test: { name, root: `${root}${dir}`, include: ["test/**/*.test.ts"], testTimeout: 20_000 },
});

export default defineConfig({
  test: {
    projects: [
      project("scripts", "scripts"),
      ...dirs("packages").map((d) => project(`@gt/${d}`, `packages/${d}`)),
      ...dirs("apps").map((d) => project(`@gt/${d}`, `apps/${d}`)),
    ],
    // With several projects, coverage paths resolve against one project root,
    // so the other packages' sources count as external: allow them explicitly.
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: `${root}coverage`,
      allowExternal: true,
      include: ["**/packages/*/src/**", "**/apps/*/src/**"],
    },
  },
});
