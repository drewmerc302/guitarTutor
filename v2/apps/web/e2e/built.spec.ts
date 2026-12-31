// The app as it is shipped: built, served as plain files, under its Content Security Policy.
// The other specs run the dev server, which has no policy (Vite needs inline scripts there).
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makePdf, type DrawBar } from "../../../packages/pdftab/test/makePdf";
import { build, preview, type PreviewServer } from "vite";
import { newProfile } from "../src/session/defaults";

const web = fileURLToPath(new URL("../", import.meta.url));
const song = (name: string): Buffer => readFileSync(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));

/** A lens as a saved copy holds it. */
const LENS = {
  key: { tonic: { letter: "A", accidental: 0 }, mode: "aeolian" },
  labels: "degree",
  colorBy: "role",
  ghosts: false,
  scale: "minor-pentatonic",
  degreesRelativeTo: "key",
  position: { system: "box", id: "box-1" },
};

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

test("the pictures of a tab and of a chord sheet move on the page all practice starts from", async ({ page }) => {
  await page.goto(`${base}/#/practice`);
  for (const [picture, parts] of [[".song-picture", 7], [".sheet-picture", 15]] as const) {
    await expect.poll(() => page.locator(picture).evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)).toBeGreaterThanOrEqual(parts);
  }
});

test("imports, plays, saves a copy and shows every screen with nothing refused", async ({ page }) => {
  const heard = await watch(page);
  const samples: string[] = [];
  page.on("response", (r) => r.ok() && r.url().includes("/samples/") && samples.push(r.url()));
  await page.goto(`${base}/#/library`);
  // Not the demo piece's own bytes: a file the Library already has is not added again (UX-13c).
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Drop D.atex", mimeType: "text/plain", buffer: song("drop-d-capo2") });
  // Nothing to warn about: the file is added and opened in Play at once.
  await expect(page).toHaveURL(/#\/play$/);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.locator('[data-marker][data-kind="active"]').first()).toBeAttached();
  await expect.poll(() => samples.length).toBeGreaterThan(0);
  for (const screen of ["Practice", "Songs", "Progress"]) {
    await page.getByRole("link", { name: screen, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Settings" }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Back up to a file" }).click();
  expect((await saved).suggestedFilename()).toMatch(/\.gtbackup$/);
  // The type faces are the app's own, not a fallback.
  expect(await page.evaluate(async () => (await document.fonts.ready, [...document.fonts].filter((f) => f.status === "loaded").length))).toBeGreaterThan(0);
  expect(heard).toEqual([]);
});

test("the Home Screen manifest and icons load under the policy (CX-06)", async ({ page }) => {
  const heard = await watch(page);
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.effectiveDirective}`)));
  await page.goto(`${base}/#/library`);
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).not.toBeNull();
  // Fetched by the page itself, which `connect-src` allows; the browser's own fetch of it is the one `manifest-src` governs.
  const manifest = await page.evaluate(async (url) => (await fetch(url)).json() as Promise<{ display: string; icons: { src: string }[] }>, href ?? "");
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) {
    const answer = await page.request.get(new URL(icon.src, `${base}/`).toString());
    expect(answer.ok(), icon.src).toBe(true);
  }
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute("href")).toBe("/icon-180.png");
  expect(heard).toEqual([]);
});

test("reads a PDF under the real policy: its reader runs in a worker of its own chunk, and nothing is refused", async ({ page }) => {
  const heard = await watch(page);
  const chunks: string[] = [];
  page.on("request", (r) => /pdfWorker-.*\.js|pdf\.worker\.min-.*\.mjs/.test(r.url()) && chunks.push(r.url()));
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP ${e.effectiveDirective}`)));
  const beat = (tick: number, fret: number) => ({ tick, duration: 960, rest: false, base: 4, dots: 0, tuplet: false, notes: [{ string: 3, fret, dead: false, vibrato: false, palmMute: false, letRing: false }] });
  const bar: DrawBar = { length: 3840, beats: [beat(0, 5), beat(960, 7), beat(1920, 5), beat(2880, 0)] };
  await page.goto(`${base}/#/library`);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Riff.pdf", mimeType: "application/pdf", buffer: Buffer.from(await makePdf([bar, bar])) });
  const panel = page.getByRole("region", { name: "Adding a file" });
  await expect(panel.getByText(/Check it against the page/)).toBeVisible();
  expect(chunks.some((u) => /pdfWorker-/.test(u))).toBe(true);
  expect(chunks.some((u) => /pdf\.worker\.min-/.test(u))).toBe(true);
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

test("a Library of 2,000 items draws at once and searches while typing", async ({ page }) => {
  // Start without the demo songs (UX-05a), as openApp does, so the Library holds exactly the 2,000 made here.
  await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-demo-sheet") ?? localStorage.setItem("guitar-tutor-subject-demo-sheet", "gone"));
  await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-demo") ?? localStorage.setItem("guitar-tutor-subject-demo", "gone"));
  await page.goto(`${base}/#/saved`);
  await page.getByRole("button", { name: "Settings" }).click();
  // A copy from before there were songs in one is the profile alone, as text.
  const profile = { ...newProfile(), savedLenses: [] as unknown[] };
  profile.savedLenses = Array.from({ length: 2000 }, (_, i) => ({ id: `lens-${String(i)}`, name: `Lens ${String(i).padStart(4, "0")} in the key of E`, lens: LENS }));
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await sheet.locator('input[type="file"]').setInputFiles({ name: "many.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(profile)) });
  await sheet.getByRole("button", { name: "Replace my data" }).click();
  const rows = page.getByRole("list", { name: "Saved practice" }).locator("> li");
  await expect(rows).toHaveCount(2000);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await expect(rows).toHaveCount(0);
  const ms = await page.evaluate(async () => {
    const frames = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    let t0 = performance.now();
    location.hash = "#/saved";
    while (document.querySelectorAll("[aria-label='Saved practice'] > li").length < 2000) await new Promise((done) => requestAnimationFrame(done));
    await frames();
    const drawn = performance.now() - t0;
    const input = document.querySelector<HTMLInputElement>("input[type=search]");
    if (input === null) throw new Error("no search box");
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const keys: number[] = [];
    for (const text of ["L", "Le", "Len", "Lens 19", "Lens 190", ""]) {
      t0 = performance.now();
      set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await frames();
      keys.push(performance.now() - t0);
    }
    return { drawn, slowest: Math.max(...keys) };
  });
  console.log(`built app, 2,000 rows: drawn in ${ms.drawn.toFixed(0)} ms, slowest keystroke ${ms.slowest.toFixed(0)} ms`);
  expect(ms.drawn, "ms to draw 2,000 rows").toBeLessThan(600);
  expect(ms.slowest, "ms for one keystroke").toBeLessThan(200);
});
