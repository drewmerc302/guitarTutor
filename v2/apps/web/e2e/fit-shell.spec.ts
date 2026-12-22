import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, scaleOf } from "./support/fit";
import { sideways } from "./support/layout";

/**
 * What the shared layer owns of the fit rule (04 section 3.1): the UI scale S
 * (CX-09), the controls and the top bar that follow it, the narrow window's one
 * screen (CX-07) and the short window's notice (CX-08). What a screen's own
 * neck, tab and controls do in the window is judged by that screen's spec, with
 * `support/fit.ts`.
 */
test.use({ deviceScaleFactor: 1 });

/** S by the formula, min(width / 1200, height / 830) kept between 1 and 1.8 and rounded down to 0.01; asserted as numbers, not recomputed. */
const SIZES = [
  { width: 1000, height: 510, scale: 1 },
  { width: 744, height: 1000, scale: 1 },
  { width: 1194, height: 690, scale: 1 },
  { width: 1470, height: 830, scale: 1 },
  { width: 1920, height: 1460, scale: 1.6 },
  { width: 2560, height: 1440, scale: 1.73 },
  { width: 3840, height: 1460, scale: 1.75 },
] as const;

async function open(page: Page, width: number, height: number, hash = "#/library"): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash });
  // The notice of a short window is dismissed by its own test; the others start as a new device does.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

for (const { width, height, scale } of SIZES) {
  test.describe(`${String(width)}x${String(height)}`, () => {
    test(`S is ${String(scale)} and the top bar and the controls follow it`, async ({ page }) => {
      await open(page, width, height);
      expect(await scaleOf(page)).toBe(scale);
      expect(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeCloseTo(16 * scale, 1);
      const bar = await page.locator(".shell-top").boundingBox();
      expect(bar?.height).toBeCloseTo(60 * scale, 0);
      const wordmark = await page.locator(".shell-top .shell-nav a").first().evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      expect(wordmark).toBeCloseTo(24 * scale, 1);
      // Touch targets are 44 x S.
      const settings = await page.getByRole("button", { name: "Settings" }).boundingBox();
      expect(settings?.height).toBeGreaterThanOrEqual(44 * scale - 0.6);
      const place = await page.locator(".shell-top .shell-nav a").first().boundingBox();
      expect(place?.height).toBeGreaterThanOrEqual(44 * scale - 0.6);
    });

    test("is the layout, not the narrow screen, and the top bar fits the window with no scrolling across", async ({ page }) => {
      await open(page, width, height);
      await expect(page.locator(".shell-top")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      // The helper the screens use: the bar, as a part, ends inside the window.
      const report = await fitOf(page, { neck: undefined, tab: undefined, controls: ".shell-top" });
      expect(report.scale).toBe(scale);
      expect(misfits(report, ["controls"]).filter((m) => !m.startsWith("the page scrolls down"))).toEqual([]);
    });
  });
}

test("the scale follows a resize of the window", async ({ page }) => {
  await open(page, 1470, 830);
  expect(await scaleOf(page)).toBe(1);
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect.poll(() => scaleOf(page)).toBe(1.73);
  await page.setViewportSize({ width: 1000, height: 510 });
  await expect.poll(() => scaleOf(page)).toBe(1);
});

test.describe("a narrow window (CX-07)", () => {
  for (const [width, height] of [
    [390, 750],
    [507, 690],
  ] as const) {
    test(`${String(width)}x${String(height)} shows one calm screen that does not scroll`, async ({ page }) => {
      await open(page, width, height);
      await expect(page.getByRole("heading", { level: 1, name: "Turn your phone sideways" })).toBeVisible();
      await expect(page.getByText(/turn your phone sideways, or make the window wider/i)).toBeVisible();
      await expect(page.locator(".shell-top")).toHaveCount(0);
      await expect(page.getByRole("navigation")).toHaveCount(0);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight)).toBeLessThanOrEqual(0);
    });
  }

  test("goes away when the window is made wider, and comes back when it is made narrow", async ({ page }) => {
    await open(page, 390, 750);
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
    await expect(page.locator(".shell-top")).toBeVisible();
    await page.setViewportSize({ width: 599, height: 900 });
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toBeVisible();
    await page.setViewportSize({ width: 600, height: 900 });
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
  });

  test("leaves the upright-phone layout out: no bottom bar, no strip title, at any narrow size", async ({ page }) => {
    await open(page, 844, 390);
    await expect(page.locator(".shell-bottom, .shell-title")).toHaveCount(0);
  });
});

test.describe("a short window (CX-08)", () => {
  test("844x340 shows the notice once, under the top bar and clear of the play controls, and OK keeps it away", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 340 });
    await openApp(page, { hash: "#/play", demo: true, notice: true });
    await withSession(page, (session) => session.shell.commands.openDoor("play"));
    await expect(page.locator(".play-transport").first()).toBeVisible();
    const notice = page.locator('[data-part="short-notice"]');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Best viewed on a tablet or computer. Everything works here too.");
    const bar = await page.locator(".shell-top").boundingBox();
    const box = await notice.boundingBox();
    expect(box?.y).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0) - 1);
    const controls = await page.locator(".play-transport").first().boundingBox();
    if (controls !== null && box !== null) {
      const overlap = Math.min(box.y + box.height, controls.y + controls.height) - Math.max(box.y, controls.y);
      expect(overlap, "the notice covers the play controls").toBeLessThanOrEqual(0);
    }
    // It does not trap focus: the page behind stays reachable, and nothing is a dialog.
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await page.getByRole("button", { name: "OK" }).click();
    await expect(notice).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".shell-top")).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  test("is not shown at 1000x510 or taller", async ({ page }) => {
    await open(page, 1000, 510);
    await expect(page.locator('[data-part="short-notice"]')).toHaveCount(0);
  });
});
