import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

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

/**
 * What the shipped page may load: its own files and nothing else. `data:` is for the two small pictures in the
 * stylesheet. The dev server goes without, because Vite needs inline scripts there. A meta element does not reach
 * the import worker, and cannot say who may frame the page: a host that can send headers should send this as one too,
 * with `frame-ancestors 'none'` added. v2/vercel.json does, so a change here is a change there.
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "manifest-src 'self'",
  "connect-src 'self'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const contentSecurityPolicy: Plugin = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }],
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy],
  // The browser tests start their own dev server beside the one a person may have open; each keeps its own
  // optimized-dependency cache, so the two never rewrite each other's (playwright.config.ts sets GT_VITE_CACHE).
  cacheDir: process.env.GT_VITE_CACHE ?? "node_modules/.vite",
  resolve: { alias },
  optimizeDeps: {
    // The import worker is created with `new Worker(new URL(...))`, which the start-up dependency scan does not
    // follow, so what only it reaches (alphaTab, through @gt/importers) was found and optimized when the first
    // file was chosen, and the dev server could reload the page then. Naming the worker as a scan entry (with the
    // page's own entry) has the scan find those dependencies up front. The PDF worker likewise (pdf.js).
    entries: ["index.html", "src/session/host/worker/importWorker.ts", "src/import/pdfWorker.ts"],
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
