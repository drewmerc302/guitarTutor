import { defineConfig } from "@playwright/test";

// The tests always start a dev server of their own, on 5180 (GT_E2E_PORT for another checkout running at the same
// time), and never reuse one a person has open on 5174: a dev server that has been hot-patching for hours serves a
// mix of old and new modules, and 120 of 146 tests failed against one (2026-12-23). `--bypass-lock` lets it run
// beside that server; its own dependency cache (GT_VITE_CACHE) keeps the two from rewriting each other's.
const port = Number(process.env.GT_E2E_PORT ?? 5180);

// Browser runs take turns, whichever checkout they start in: two at once take every core and time out for no fault of
// the tests (scripts/locked.ts). The pnpm scripts hold that lock; a run started around them is sent back to them.
if (process.argv.includes("test") && !process.argv.includes("--list") && process.env.GT_TEST_LOCK_HELD === undefined) {
  throw new Error("Start browser tests with pnpm, so that runs take turns: pnpm e2e:changed, or pnpm e2e:quick e2e/<name>.spec.ts");
}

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
  // Tests within a file run in parallel too; otherwise the largest file (play.spec.ts, 119 tests) runs on one worker
  // and sets the length of every run. A file whose tests depend on their order says so with mode "serial".
  fullyParallel: true,
  projects: [
    { name: "core", testIgnore: MATRIX, use: chromium },
    { name: "matrix", testMatch: MATRIX, use: chromium },
  ],
  webServer: {
    command: `pnpm exec vite --port ${port} --strictPort --bypass-lock`,
    env: { GT_VITE_CACHE: "node_modules/.vite-e2e" },
    url: `http://localhost:${port}`,
    // A server already on this port is another run's, or a stale one: fail rather than test against it.
    reuseExistingServer: false,
  },
});
