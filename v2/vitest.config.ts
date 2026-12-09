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
  test: { name, root: `${root}${dir}`, include: ["test/**/*.test.ts"] },
});

export default defineConfig({
  test: {
    projects: [
      project("scripts", "scripts"),
      ...dirs("packages").map((d) => project(`@gt/${d}`, `packages/${d}`)),
      ...dirs("apps").map((d) => project(`@gt/${d}`, `apps/${d}`)),
    ],
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["packages/*/src/**", "apps/*/src/**"],
    },
  },
});
