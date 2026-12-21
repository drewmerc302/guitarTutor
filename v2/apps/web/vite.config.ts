import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const v2 = fileURLToPath(new URL("../../", import.meta.url));
const packagesDir = `${v2}packages`;

// Cross-package imports resolve straight to source, same scheme as v2/vitest.config.ts.
const alias = Object.fromEntries(
  (existsSync(packagesDir)
    ? readdirSync(packagesDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : []
  ).map((d) => [`@gt/${d}`, `${packagesDir}/${d}/src/index.ts`]),
);

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  optimizeDeps: {
    // The import worker is created with `new Worker(new URL(...))`, which the start-up dependency scan does not
    // follow, so what only it reaches (alphaTab, through @gt/importers) was found and optimized when the first
    // file was chosen, and the dev server could reload the page then. Naming the worker as a scan entry (with the
    // page's own entry) has the scan find those dependencies up front.
    entries: ["index.html", "src/session/host/worker/importWorker.ts"],
  },
  server: {
    port: 5174,
    strictPort: true,
    // Let e2e support code import fixtures from v2/fixtures with ?raw.
    fs: { allow: [v2] },
  },
  preview: { port: 5174, strictPort: true },
  worker: { format: "es" },
});
