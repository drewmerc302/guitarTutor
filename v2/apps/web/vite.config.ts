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
  server: {
    port: 5174,
    strictPort: true,
    // Let e2e support code import fixtures from v2/fixtures with ?raw.
    fs: { allow: [v2] },
  },
  preview: { port: 5174, strictPort: true },
  worker: { format: "es" },
});
