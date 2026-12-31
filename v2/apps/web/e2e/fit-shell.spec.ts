import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, scaleOf } from "./support/fit";
import { settled, sideways } from "./support/layout";

/**
 * What the shared layer owns of the fit rule (04 sections 3.1 and 3.2): the UI
 * scale S (CX-09), which only the music follows (DX-01), the chrome's density by
 * the pointer (DX-02), the narrow window's one screen (CX-07) and the short
 * window's notice (CX-08). What a screen's own
 * neck, tab and controls do in the window is judged by that screen's spec, with
 * `support/fit.ts`.
 */
test.use({ deviceScaleFactor: 1 });

/** S by the formula, min(width / 1200, height / 830) kept between 1 and 1.8 and rounded down to 0.01; asserted as numbers, not recomputed. */
const SIZES = [
  { width: 1000, height: 510, scale: 1 },
  { width: 744, height: 1000, scale: 1 },
  { width: 1470, height: 830, scale: 1 },
  { width: 1920, height: 1460, scale: 1.6 },
  { width: 3840, height: 1460, scale: 1.75 },
] as const;

async function open(page: Page, width: number, height: number, hash = "#/library"): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash });
  // The notice of a short window is dismissed by its own test; the others start as a new device does.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The chrome of the top bar as drawn: its height, Settings' height, and the text sizes of the wordmark, a place and Settings. */
async function chrome(page: Page): Promise<{ bar: number; settings: number; place: number; text: number[] }> {
  return page.evaluate(() => {
    const size = (el: Element | null): number => (el === null ? 0 : Number.parseFloat(getComputedStyle(el).fontSize));
    const settings = [...document.querySelectorAll(".shell-top button")].find((b) => b.textContent?.trim() === "Settings") ?? null;
    return {
      bar: document.querySelector(".shell-top")?.getBoundingClientRect().height ?? 0,
      settings: settings?.getBoundingClientRect().height ?? 0,
      place: document.querySelector(".shell-top .shell-nav a")?.getBoundingClientRect().height ?? 0,
      text: [size(document.querySelector(".shell-wordmark")), size(document.querySelector(".shell-top .shell-nav a")), size(settings), size(document.querySelector(".shell-main"))],
    };
  });
}

/** Forces a density on the root, as a test may (DX-02): `data-density` wins over the pointer. */
async function density(page: Page, d: "mouse" | "touch"): Promise<void> {
  await page.evaluate((v) => document.documentElement.setAttribute("data-density", v), d);
}

for (const { width, height, scale } of SIZES) {
  test(`${String(width)}x${String(height)}: S is ${String(scale)} for the music and the chrome does not follow it (DX-01); it is the layout, not the narrow screen, and the top bar fits with no scrolling across`, async ({ page }) => {
    await open(page, width, height);
    expect(await scaleOf(page)).toBe(scale);
    // The root's font size is the reader's own, on every window.
    expect(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(16);
    // With a mouse: a 44 px bar, Settings a 32 px control, places in 17 px wood type.
    const drawn = await chrome(page);
    expect(drawn.bar).toBeCloseTo(44, 0);
    expect(drawn.settings).toBeCloseTo(32, 0);
    expect(drawn.place).toBeGreaterThanOrEqual(32 - 0.5);
    expect(drawn.text[1]).toBeCloseTo(17, 1);
    await expect(page.locator(".shell-top")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toHaveCount(0);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    // The helper the screens use: the bar, as a part, ends inside the window.
    const report = await fitOf(page, { neck: undefined, tab: undefined, controls: ".shell-top" });
    expect(report.scale).toBe(scale);
    expect(misfits(report, ["controls"]).filter((m) => !m.startsWith("the page scrolls down"))).toEqual([]);
  });
}

test.describe("density follows the pointer, not the window (DX-02)", () => {
  for (const [d, bar, settings] of [
    ["mouse", 44, 32],
    ["touch", 52, 44],
  ] as const) {
    test(`${d}: the top bar is ${String(bar)} px and Settings ${String(settings)} px at 1470x830 and at 3840x1460, with the chrome's text the same size at both`, async ({ page }) => {
      await open(page, 1470, 830);
      await density(page, d);
      const small = await chrome(page);
      await open(page, 3840, 1460);
      await density(page, d);
      const large = await chrome(page);
      for (const drawn of [small, large]) {
        expect(drawn.bar).toBeCloseTo(bar, 0);
        expect(drawn.settings).toBeCloseTo(settings, 0);
        expect(drawn.place).toBeGreaterThanOrEqual(settings - 0.5);
      }
      expect(large.text).toEqual(small.text);
      // Control text is 14 px with a mouse and 16 on touch; a command 16 and 18, in the display face.
      expect(small.text[2]).toBe(d === "mouse" ? 16 : 18);
      expect(small.text[3]).toBe(d === "mouse" ? 14 : 16);
    });
  }

  test("the forced density is the one drawn, whichever the pointer: data-density on the root wins", async ({ page }) => {
    await open(page, 1180, 820);
    await density(page, "touch");
    expect((await chrome(page)).settings).toBeCloseTo(44, 0);
    await density(page, "mouse");
    expect((await chrome(page)).settings).toBeCloseTo(32, 0);
  });
});

test.describe("density on a touch screen (DX-02)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("a coarse pointer is drawn at the touch density, unless the root says mouse", async ({ page }) => {
    await open(page, 1180, 820);
    expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)).toBe(true);
    expect((await chrome(page)).bar).toBeCloseTo(52, 0);
    await density(page, "mouse");
    expect((await chrome(page)).bar).toBeCloseTo(44, 0);
  });
});

test.describe("a tablet held upright", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("says it is best in landscape until it is turned, and again the next time it is upright", async ({ page }) => {
    const says = page.getByRole("dialog", { name: "Best viewed in landscape" });
    await open(page, 820, 1180);
    await expect(says).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(says).toBeHidden();
    await page.setViewportSize({ width: 820, height: 1180 });
    await says.getByRole("button", { name: "Keep it upright" }).click();
    await expect(says).toBeHidden();
    await page.setViewportSize({ width: 1180, height: 820 });
    // Turned back within one frame, the page would never have been on its side.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(says).toBeVisible();
  });
});

test.describe("a phone or a tablet in a browser", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("says once that it is best as an app, before anything about landscape, and never again after the X", async ({ page }) => {
    // Only Safari on an iPhone or an iPad has this, and it is false in a browser.
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: false }));
    const says = page.getByRole("dialog", { name: "Works best as an app" });
    const upright = page.getByRole("dialog", { name: "Best viewed in landscape" });
    await open(page, 820, 1180);
    await expect(says).toBeVisible();
    await expect(upright).toBeHidden();
    await says.getByRole("button", { name: "All the steps" }).click();
    await expect(says.getByRole("listitem")).toHaveCount(3);
    await says.getByRole("button", { name: /^Close/ }).click();
    await expect(says).toBeHidden();
    await expect(upright).toBeVisible();
    await open(page, 390, 844);
    await expect(page.getByRole("heading", { name: "Turn your phone sideways" })).toBeVisible();
    await expect(says).toBeHidden();
  });
});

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
      for (const name of ["Practice", "Songs", "Progress"]) {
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
    await withSession(page, (session) => session.library.commands.openItem(session.library.getState().demo.id));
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
    [744, 1000],
    [844, 390],
  ] as const) {
    test(`${String(width)}x${String(height)}: the places and Settings are in the window, nothing scrolls sideways, and the Settings sheet shows Close`, async ({ page }) => {
      await open(page, width, height);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      for (const name of ["Practice", "Songs", "Progress"]) {
        const box = await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).boundingBox();
        expect(box, name).not.toBeNull();
        expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width + 0.5, `${name} is across the window`).toBe(true);
      }
      const settings = await page.getByRole("button", { name: "Settings" }).boundingBox();
      expect((settings?.x ?? -1) >= 0 && (settings?.x ?? 0) + (settings?.width ?? 0) <= width + 0.5, "Settings is across the window").toBe(true);
      await page.getByRole("button", { name: "Settings" }).click();
      const sheet = page.getByRole("dialog", { name: "Settings" });
      await expect(sheet).toBeVisible();
      await settled(page);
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
    await withSession(page, (session) => session.library.commands.openItem(session.library.getState().demo.id));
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
