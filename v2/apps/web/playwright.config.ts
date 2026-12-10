import { defineConfig } from "@playwright/test";

const port = 5174;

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
    command: "pnpm exec vite",
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
