import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { leastTarget } from "./support/layout";

/**
 * The note after a file is added (UX-12b): about 340 px wide, under the top
 * bar and over nothing of it, at the top of the window (J58), with Undo, which
 * takes the file out again and goes back to where the player was.
 */
test.use({ deviceScaleFactor: 1 });

const FILE = { name: `${SONG.name}.atex`, mimeType: "application/octet-stream", buffer: Buffer.from(SONG.text) };

/** A file added by the session's own command: the note, and the Library stays. (A file chosen on the Library page is opened in Play: see library.spec.) */
async function addFromLibrary(page: Page): Promise<void> {
  await withSession(
    page,
    async (s, file) => {
      const read = await s.library.commands.importFile(new File([file.text], file.name));
      if (!read.ok) throw new Error(read.message);
      await s.library.commands.acceptImport();
    },
    { name: FILE.name, text: SONG.text },
  );
}

const box = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> =>
  (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

for (const [width, height] of [
  [1180, 820],
  [700, 600],
] as const) {
  test(`at ${String(width)} by ${String(height)} the note is small, under the top bar, and Undo takes the file out again`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page);
    await addFromLibrary(page);
    const note = page.locator(".op-note");
    await expect(note).toBeVisible();
    await expect(note).toContainText(/^Added /);
    const n = await box(page, ".op-note");
    const bar = await box(page, ".shell-top");
    expect(n.width, "about 340 px wide").toBeLessThanOrEqual(Math.min(360, width - 16));
    expect(n.width).toBeGreaterThanOrEqual(Math.min(300, width - 40));
    expect(n.height, "a line or two, not a band").toBeLessThanOrEqual(120);
    expect(n.y, "under the top bar").toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    expect(n.y, "at the top of the window").toBeLessThanOrEqual(bar.y + bar.height + 24);
    expect(n.x + n.width, "inside the window").toBeLessThanOrEqual(width);
    expect(n.x).toBeGreaterThanOrEqual(0);
    const undo = note.getByRole("button", { name: "Undo" });
    const u = (await undo.boundingBox()) ?? { width: 0, height: 0 };
    // As large as the density asks: 44 px on touch, 32 px tall with a mouse (6.1 rule 6, DX-02).
    const least = await leastTarget(page);
    expect(u.height, "Undo is as tall as a control").toBeGreaterThanOrEqual(least.down);
    expect(u.width, "Undo is as wide as a target").toBeGreaterThanOrEqual(least.across);
    expect(await withSession(page, (s) => s.library.getState().total)).toBe(1);
    await undo.click();
    await expect(note).toHaveCount(0);
    await expect.poll(() => withSession(page, (s) => s.library.getState().total)).toBe(0);
    await expect(page.getByRole("list", { name: "Deleted items" })).toHaveCount(0);
    await expect(page).toHaveURL(/#\/library$/);
  });
}

for (const [width, height] of [
  [844, 390],
  [667, 375],
] as const) {
  test(`at ${String(width)} by ${String(height)} the note covers no part of the screen's own heading`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page);
    const heading = page.locator("main h1").first();
    await expect(heading).toBeVisible();
    const before = await box(page, "main h1");
    await addFromLibrary(page);
    await expect(page.locator(".op-note")).toBeVisible();
    // Adding scrolled the page to its form; the heading is looked at from the top, where the note would cover it.
    await page.evaluate(() => window.scrollTo(0, 0));
    const n = await box(page, ".op-note");
    const h = await box(page, "main h1");
    expect(h.y, "the heading is held below the note").toBeGreaterThanOrEqual(n.y + n.height - 1);
    expect(h.y, "and was held down, not left where it was").toBeGreaterThan(before.y);
    // The note goes; the screen comes back to where it was.
    await page.locator(".op-note").getByRole("button", { name: /^Undo/ }).click();
    await expect(page.locator(".op-note")).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect((await box(page, "main h1")).y).toBeCloseTo(before.y, 0);
  });
}

test("the note waits while the pointer is on it or the focus is inside it, and Undo is among the first things Tab reaches", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page);
  await addFromLibrary(page);
  const note = page.locator(".op-note");
  await expect(note).toBeVisible();
  // Undo has a name that says what it takes out, and the note says that Undo is offered.
  await expect(note.getByRole("button", { name: /^Undo adding / })).toBeVisible();
  await expect(note).toContainText("Undo is offered");
  // Early in the tab order: after the skip link and nothing else.
  await page.getByRole("link", { name: "Skip to the screen" }).focus();
  await page.keyboard.press("Tab");
  await expect(note.getByRole("button", { name: /^Undo adding / })).toBeFocused();
  // While the focus is inside, the note stays well past the time it would have gone.
  await page.waitForTimeout(8000);
  await expect(note).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(note).toHaveCount(0);
  // The focus goes back to the screen when the control that started it is gone.
  await expect(page.getByRole("main")).toBeFocused();
});

test("Alt+Z takes the file out from anywhere on the page, and the note says so and the key list names it", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page);
  await addFromLibrary(page);
  const note = page.locator(".op-note");
  await expect(note).toContainText("Press Alt+Z to undo.");
  await expect(note.getByRole("button", { name: /^Undo adding / })).toHaveAttribute("aria-keyshortcuts", "Alt+Z");
  // The focus is somewhere in the middle of the page, not in the note.
  await page.getByRole("main").focus();
  expect(await withSession(page, (s) => s.library.getState().total)).toBe(1);
  await page.keyboard.press("Alt+KeyZ");
  await expect(note).toHaveCount(0);
  await expect.poll(() => withSession(page, (s) => s.library.getState().total)).toBe(0);
  // With no note up, the key does nothing.
  await page.keyboard.press("Alt+KeyZ");
  expect(await withSession(page, (s) => s.shell.getState().toast)).toBeNull();
  await page.keyboard.press("Shift+Slash");
  await expect(page.getByRole("dialog", { name: "Hands-free keys" }).getByText("Alt+Z", { exact: true })).toBeVisible();
});

test("a message that only tells stays large and has no Undo", async ({ page }) => {
  await openApp(page);
  await withSession(page, (s) => s.explore.commands.saveLens("Morning box"));
  await expect(page.locator(".op-toast p")).toHaveText("Saved Morning box");
  await expect(page.locator(".op-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("added from Play, Undo closes the piece again and Play is as it was", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/play" });
  await page.locator('input[type="file"]').setInputFiles(FILE);
  await expect.poll(() => withSession(page, (s) => s.play.getState().status)).toBe("ready");
  await page.locator(".op-note").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => withSession(page, (s) => s.library.getState().total)).toBe(0);
  await expect(page).toHaveURL(/#\/play$/);
  await expect.poll(() => withSession(page, (s) => s.play.getState().status)).not.toBe("ready");
});

test("Escape dismisses the note, from inside it, and the focus goes back to where it was", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/practice" });
  await addFromLibrary(page);
  const note = page.locator(".op-note");
  await expect(note).toBeVisible();
  await page.getByRole("link", { name: "Skip to the screen" }).focus();
  await page.keyboard.press("Tab");
  await expect(note.getByRole("button", { name: /^Undo adding / })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(note).toHaveCount(0);
  // The focus does not fall to the page: it is back on the screen, where it was when the note came or in its main region.
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement?.closest(".op-note") === null)).toBe(true);
});

test("Escape dismisses the note when it is the newest thing, with the focus elsewhere", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/practice" });
  await page.getByRole("button", { name: "Settings" }).focus();
  await addFromLibrary(page);
  await expect(page.locator(".op-note")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".op-note")).toHaveCount(0);
});

// On a phone the note lies over nothing that can take the focus; on a window as narrow as this one the note lies over the end of the Show row of Explore (a wider one has empty paper at the top right, so at a desk size the Library and Practice, which have a control there, stand for the rule).
for (const [width, height, hash] of [[700, 600, "#/practice"], [1180, 820, "#/library"], [1180, 820, "#/practice"], [1470, 830, "#/library"]] as const) {
  test(`the note never covers the control that has the focus, at ${String(width)} by ${String(height)} on ${hash}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page, { hash });
    await addFromLibrary(page);
    await expect(page.locator(".op-note")).toBeVisible();
    // Whatever can take the focus under the note: the focus goes there, and the note gives way.
    const under = await page.evaluate(() => {
      const n = document.querySelector(".op-note")?.getBoundingClientRect();
      if (n === undefined) return null;
      const found = [...document.querySelectorAll<HTMLElement>("main button, main a[href], main input, main [tabindex]")].find((el) => {
        const r = el.getBoundingClientRect();
        return el.tabIndex >= -1 && r.width > 0 && r.right > n.left && r.left < n.right && r.bottom > n.top && r.top < n.bottom;
      });
      if (found === undefined) return null;
      found.setAttribute("data-under-note", "");
      return true;
    });
    expect(under, "something on the screen lies under the note").toBe(true);
    // The person moves on (a key), then the focus goes under the note: it gives way. A move the page makes alone does not take it away.
    await page.keyboard.press("Shift");
    await page.locator("[data-under-note]").focus();
    await expect(page.locator(".op-note")).toHaveCount(0);
  });
}
