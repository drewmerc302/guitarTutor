import { defineConfig } from "@playwright/test";

// GT_E2E_PORT lets a second checkout run its own suite without reusing this
// one's dev server (reuseExistingServer matches by URL; ledger J47).
const port = Number(process.env.GT_E2E_PORT ?? 5174);

// The size matrix: every screen at many window sizes, the reference gallery and the hostile files. About half the
// tests; they matter when a layout or a reader changes. `pnpm e2e` runs both projects (do it once before a merge),
// `pnpm e2e:quick` only `core`, and `pnpm e2e:changed` the specs for what changed (scripts/e2e-areas.ts).
const MATRIX = /(^|\/)(fit-[a-z]+|sizes|reference|hostile)\.spec\.ts$/;

const chromium = {
  browserName: "chromium" as const,
  headless: true,
  // precise memory info: performance.memory.usedJSHeapSize is exact, not bucketed (e2e/hostile.spec.ts heap columns).
  // No real audio output: the audio clock then runs off a timer. With a real device it can stall (currentTime stuck near 0),
  // which fails every playback test at tick 0. Offline renders do not use the device.
  launchOptions: {
    args: ["--autoplay-policy=no-user-gesture-required", "--enable-precise-memory-info", "--disable-audio-output"],
  },
};

export default defineConfig({
  testDir: "e2e",
  // Screenshot snapshots are committed next to the specs.
  snapshotPathTemplate: "{testDir}/{testFileDir}/__screenshots__/{testFileName}/{arg}{ext}",
  reporter: "list",
  retries: 0,
  use: { baseURL: `http://localhost:${port}` },
  // Four, not half the cores: the machine stays usable while a full run goes (about 10 minutes for the whole suite).
  workers: 4,
  projects: [
    { name: "core", testIgnore: MATRIX, use: chromium },
    { name: "matrix", testMatch: MATRIX, use: chromium },
  ],
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
  },
});
