import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Failures of the import worker that only its test page (`#/harness`, src/harness) can make: a prepared piece corrupted
 * below the depth the host checks, and a prepare that never answers.
 * What a player meets is tested on the real screens (library, play, tracks, built and shell specs); the worker's host
 * in test/harness/importHost.test.ts, and a real worker that hangs in e2e/hostile.spec.ts.
 */
const fixturePath = (name: string): string => fileURLToPath(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));

interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const fixtureFile = (name: string): UploadFile => ({
  name: `${name}.atex`,
  mimeType: "text/plain",
  buffer: readFileSync(fixturePath(name)),
});

/** What the dev build exposes on `window` for tests (src/harness, `import.meta.env.DEV` only). */
interface DevHook {
  workerFactory?: () => unknown;
}
type HookWindow = Window & { __gtHarness?: DevHook };

const OUTCOME = '[data-testid="import-report"], [data-testid="import-failure"]';
const outcome = (page: Page): Locator => page.locator(OUTCOME).first();

/** Opens the page and waits for the harness. */
async function open(page: Page): Promise<void> {
  await page.goto("/#/harness");
  await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
}

/**
 * Chooses a file and waits for the import to end. (vite.config.ts lists the
 * import worker as a scan entry, so the dev server has the worker's
 * dependencies optimized up front and does not reload the page on the first
 * file.)
 */
async function choose(page: Page, file: UploadFile, timeout = 30_000): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(file);
  await outcome(page).waitFor({ timeout });
}

test.describe("import harness", () => {
  test.describe.configure({ timeout: 90_000 });

  test("r: a prepared piece that passes the reply check but cannot be played is a failed prepare, not a blank page", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page);
    await choose(page, fixtureFile("bend-full")); // warm the worker module
    await expect(page.getByTestId("import-report")).toBeVisible();
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      // The real worker, with its prepare reply corrupted below the depth the host checks.
      hook.workerFactory = () => {
        const real = new Worker("/src/session/host/worker/importWorker.ts", { type: "module" });
        const w: { onmessage: ((e: { data: unknown }) => void) | null; [k: string]: unknown } = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          postMessage: (m: unknown, t?: Transferable[]) => real.postMessage(m, t ?? []),
          terminate: () => real.terminate(),
        };
        real.onmessage = (e: MessageEvent) => {
          const d = e.data as { type?: string; ok?: boolean; prepared?: { timeline: { events: unknown[] } } };
          if (d.type === "prepare" && d.ok === true && d.prepared !== undefined) d.prepared.timeline.events = [null];
          w.onmessage?.({ data: d });
        };
        return w;
      };
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-failure")).toContainText("prepare-failed", { timeout: 10_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible(); // the page is not blank
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
    expect(await page.evaluate(() => 1 + 1)).toBe(2);

    // The real worker works again afterwards, and the player comes back.
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook !== undefined) delete hook.workerFactory;
    });
    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(1, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test("p: a prepare that times out resets the page to 'the file must be reloaded'; the track select waits while preparing", { tag: "@slow" }, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await choose(page, fixtureFile("bend-full")); // warm the worker module
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      const track = { id: "t0", name: "Guitar", strings: 6, tuning: [64, 59, 55, 50, 45, 40], capo: 0, isPercussion: false, noteCount: 4, confidence: { sequence: 1, timing: 1, articulation: 1 } };
      const report = {
        format: "alphatex",
        tracks: [track, { ...track, id: "t1", name: "Second" }],
        defaultTrackId: "t0",
        confidence: { sequence: 1, timing: 1, articulation: 1 },
        issues: [{ severity: "info", code: "bend-units-rescaled", message: "an issue" }],
      };
      hook.workerFactory = () => {
        const w: { onmessage: ((e: { data: unknown }) => void) | null; [k: string]: unknown } = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          terminate() {},
          postMessage(m: unknown) {
            const request = m as { id: number; type: string };
            if (request.type === "import") setTimeout(() => w.onmessage?.({ data: { id: request.id, type: "import", ok: true, report, ms: 1 } }), 0);
            // a prepare is never answered
          },
        };
        return w;
      };
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-report")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Track" })).toBeDisabled(); // preparing
    const failure = page.getByTestId("import-failure");
    await expect(failure).toBeVisible({ timeout: 15_000 });
    await expect(failure).toContainText(/file must be reloaded/i);
    await expect(failure).not.toContainText(/issue/i); // not the report's issue count
    expect((await failure.innerText()).match(/import-timeout/g)?.length ?? 0).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("import-report")).toHaveCount(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
  });

});
