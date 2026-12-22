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

test.describe("a narrow desktop window (CX-07)", () => {
  // A desktop browser never shows "Turn your phone sideways", however far it is zoomed in: the app is laid out at a minimum of 600 px and the page scrolls sideways.
  for (const [width, height] of [
    [500, 800],
    [320, 700],
  ] as const) {
    test(`${String(width)}x${String(height)} with a mouse shows the app, not the message, with every place and Settings reachable`, async ({ page }) => {
      await open(page, width, height);
      await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
      await expect(page.locator(".shell-top")).toBeVisible();
      for (const name of ["Explore", "Practice", "Play", "Library"]) {
        const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeVisible();
      }
      await page.getByRole("button", { name: "Settings" }).click();
      await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
      await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Close" }).click();
      // Nothing is hidden: what does not fit is for the page to scroll sideways to.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeGreaterThanOrEqual(600);
    });
  }
});

test.describe("a narrow touch window (CX-07)", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [width, height] of [
    [390, 750],
    [507, 690],
  ] as const) {
    test(`${String(width)}x${String(height)} shows one calm screen that does not scroll`, async ({ page }) => {
      await open(page, width, height);
      await expect(page.getByRole("heading", { level: 1, name: "Turn your phone sideways" })).toBeVisible();
      await expect(page.getByText(/turn your phone sideways, or make the window wider/i)).toBeVisible();
      // The app stays mounted behind it, hidden and inert (it keeps its state across a turn of the phone).
      await expect(page.locator(".shell-top")).toBeHidden();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(page).toHaveTitle("Turn your phone sideways | Guitar Tutor");
      await expect(page.getByRole("heading", { level: 1, name: "Turn your phone sideways" })).toBeFocused();
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight)).toBeLessThanOrEqual(0);
    });
  }

  test("is the message on a touch device at 390x844", async ({ page }) => {
    await open(page, 390, 844);
    await expect(page.getByRole("heading", { level: 1, name: "Turn your phone sideways" })).toBeVisible();
  });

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

  test("keeps the app, and what was in it, across a turn of the phone: sideways, upright, sideways", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, { hash: "#/play", demo: true });
    await withSession(page, (session) => session.shell.commands.openDoor("play"));
    await expect(page.locator(".play-transport").first()).toBeVisible();
    await withSession(page, (session) => session.play.commands.seekBar(3));
    await withSession(page, (session) => session.play.commands.loopCurrentBar());
    await withSession(page, (session) => session.play.commands.play());
    await page.waitForTimeout(300);
    const pause = page.getByRole("button", { name: "Pause" });
    await pause.focus();
    const before = await withSession(page, (session) => ({ loop: session.play.getState().transport?.loop ?? null, screen: session.shell.getState().screen, lens: session.play.getState().lens?.title ?? null }));
    expect(before.loop).not.toBeNull();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { level: 1, name: "Turn your phone sideways" })).toBeFocused();
    await expect(page).toHaveTitle("Turn your phone sideways | Guitar Tutor");
    // Nothing plays behind the screen that says to turn the phone.
    await expect.poll(() => withSession(page, (session) => session.play.getState().transport?.playing ?? true)).toBe(false);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
    const after = await withSession(page, (session) => ({ loop: session.play.getState().transport?.loop ?? null, screen: session.shell.getState().screen, lens: session.play.getState().lens?.title ?? null }));
    expect(after).toEqual(before);
    await expect(page).toHaveTitle(/\| Guitar Tutor$/);
    await expect(page).not.toHaveTitle(/Turn your phone sideways/);
    // The focus is back on the control it was on (Pause has become Play: the same button).
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-part") ?? document.activeElement?.textContent ?? "")).toMatch(/play|Play/);
    // Settings stays open across a turn, too.
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  });

  test("leaves the upright-phone layout out: no bottom bar, no strip title, at any narrow size", async ({ page }) => {
    await open(page, 844, 390);
    await expect(page.locator(".shell-bottom, .shell-title")).toHaveCount(0);
  });
});

test.describe("200% text in a window that is laid out (CX-09)", () => {
  for (const [width, height] of [
    [600, 844],
    [700, 900],
    [744, 1000],
    [768, 1024],
    [800, 900],
    [844, 390],
  ] as const) {
    test(`${String(width)}x${String(height)}: the places and Settings are in the window, nothing scrolls sideways, and the Settings sheet shows Close`, async ({ page }) => {
      await open(page, width, height);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      for (const name of ["Explore", "Practice", "Play", "Library"]) {
        const box = await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).boundingBox();
        expect(box, name).not.toBeNull();
        expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width + 0.5, `${name} is across the window`).toBe(true);
      }
      const settings = await page.getByRole("button", { name: "Settings" }).boundingBox();
      expect((settings?.x ?? -1) >= 0 && (settings?.x ?? 0) + (settings?.width ?? 0) <= width + 0.5, "Settings is across the window").toBe(true);
      await page.getByRole("button", { name: "Settings" }).click();
      const sheet = page.getByRole("dialog", { name: "Settings" });
      await expect(sheet).toBeVisible();
      const close = await sheet.getByRole("button", { name: "Close" }).boundingBox();
      expect((close?.x ?? -1) >= 0 && (close?.x ?? 0) + (close?.width ?? 0) <= width + 0.5, "Close is across the window").toBe(true);
      expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    });
  }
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
    // It is heard: a status region says it a moment after the page is there.
    await expect(page.locator('[role="status"]').filter({ hasText: "Best viewed on a tablet or computer" })).toHaveCount(1);
    await page.getByRole("button", { name: /^Got it/ }).click();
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
