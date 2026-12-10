import { defineConfig } from "@playwright/test";

// GT_E2E_PORT lets a second checkout run its own suite without reusing this
// one's dev server (reuseExistingServer matches by URL; ledger J47).
const port = Number(process.env.GT_E2E_PORT ?? 5174);

export default defineConfig({
  testDir: "e2e",
  // Screenshot snapshots are committed next to the specs.
  snapshotPathTemplate: "{testDir}/{testFileDir}/__screenshots__/{testFileName}/{arg}{ext}",
  reporter: "list",
  retries: 0,
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        headless: true,
        launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
      },
    },
  ],
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
  },
});
