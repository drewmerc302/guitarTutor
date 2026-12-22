import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";

/**
 * The note after a file is added (UX-12b): about 340 px wide, under the top
 * bar and over nothing of it, at the top of the window (J58), with Undo, which
 * takes the file out again and goes back to where the player was.
 */
test.use({ deviceScaleFactor: 1 });

const FILE = { name: `${SONG.name}.atex`, mimeType: "application/octet-stream", buffer: Buffer.from(SONG.text) };

async function addFromLibrary(page: Page): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(FILE);
  await page.getByRole("region", { name: "Adding a file" }).getByRole("button", { name: "Add to the Library" }).click();
}

const box = async (page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> =>
  (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

for (const [width, height] of [
  [1180, 820],
  [390, 844],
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
    expect(Math.min(u.width, u.height), "Undo is a 44 px target").toBeGreaterThanOrEqual(44);
    expect(await withSession(page, (s) => s.library.getState().total)).toBe(1);
    await undo.click();
    await expect(note).toHaveCount(0);
    await expect.poll(() => withSession(page, (s) => s.library.getState().total)).toBe(0);
    await expect(page.getByRole("list", { name: "Deleted items" })).toHaveCount(0);
    await expect(page).toHaveURL(/#\/library$/);
  });
}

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
