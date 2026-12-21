// The app as it is shipped: built, served as plain files, under its Content Security Policy.
// The other specs run the dev server, which has no policy (Vite needs inline scripts there).
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { build, preview, type PreviewServer } from "vite";

const web = fileURLToPath(new URL("../", import.meta.url));
const song = (name: string): Buffer => readFileSync(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));

let server: PreviewServer;
let base = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const outDir = test.info().outputPath("built");
  const configFile = `${web}vite.config.ts`;
  await build({ root: web, configFile, logLevel: "error", build: { outDir, emptyOutDir: true } });
  server = await preview({ root: web, configFile, logLevel: "error", build: { outDir }, preview: { port: 0, strictPort: false } });
  base = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await server.close();
});

/** Everything the policy refused and every error, from the page and from its workers. */
async function watch(page: Page): Promise<string[]> {
  const heard: string[] = [];
  page.on("console", (m) => m.type() === "error" && heard.push(m.text()));
  page.on("pageerror", (e) => heard.push(e.message));
  page.on("requestfailed", (r) => heard.push(`${r.url()} ${r.failure()?.errorText ?? ""}`));
  return heard;
}

test("imports, plays, saves a copy and shows every screen with nothing refused", async ({ page }) => {
  const heard = await watch(page);
  const samples: string[] = [];
  page.on("response", (r) => r.ok() && r.url().includes("/samples/") && samples.push(r.url()));
  await page.goto(`${base}/#/library`);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Minor blues.atex", mimeType: "text/plain", buffer: song("blues-12bar-bm") });
  await page.getByRole("button", { name: "Add to the Library" }).click();
  await page.getByRole("button", { name: /^Open / }).first().click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.locator('[data-marker][data-kind="active"]').first()).toBeAttached();
  await expect.poll(() => samples.length).toBeGreaterThan(0);
  for (const screen of ["Explore", "Practice", "Library"]) {
    await page.getByRole("link", { name: screen, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Settings" }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a copy to a file" }).click();
  expect((await saved).suggestedFilename()).toMatch(/\.json$/);
  // The type faces are the app's own, not a fallback.
  expect(await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].filter((f) => f.status === "loaded").length))).toBeGreaterThan(0);
  expect(heard).toEqual([]);
});

test("refuses scripts, connections and frames that are not its own", async ({ page }) => {
  await page.goto(`${base}/#/library`);
  const refused = await page.evaluate(async () => {
    const seen: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => seen.push(e.effectiveDirective));
    const script = document.createElement("script");
    script.textContent = "globalThis.injected = true";
    document.body.append(script);
    const frame = document.createElement("iframe");
    frame.src = "https://example.invalid/";
    document.body.append(frame);
    await fetch("https://example.invalid/").catch(() => undefined);
    await new Promise((done) => setTimeout(done, 200));
    return { seen: seen.sort(), injected: "injected" in globalThis };
  });
  expect(refused).toEqual({ seen: ["connect-src", "frame-src", "script-src-elem"], injected: false });
});
