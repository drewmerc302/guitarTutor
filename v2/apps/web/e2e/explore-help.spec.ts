import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The help of Explore in a real browser: "What am I looking at" beside the key
 * and its sheet, and the line under each scale, chord type and chart card.
 */
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

const help = (page: Page) => page.getByRole("button", { name: "What am I looking at", exact: true });
const sheet = (page: Page) => page.getByRole("dialog", { name: "What you're looking at" });

async function open(page: Page): Promise<void> {
  await openApp(page, { hash: "#/practice" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test("the sheet says what is on the neck, opens and closes from the keys, and gives the focus back", async ({ page }) => {
  await open(page);
  await help(page).focus();
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText("minor pentatonic");
  await expect(sheet(page)).toContainText("Natural minor, no 2 or b6. Five notes, the heart of blues and rock.");
  // One entry for each item of the key, in its order.
  const items = await page.locator('[aria-label="What the markers mean"] > li').allTextContents();
  expect(await sheet(page).locator(".explore-help-dots dt").allTextContents()).toEqual(items);
  for (const heading of ["On the neck now", "The dots", "The labels", "Words"]) await expect(sheet(page).getByRole("heading", { name: heading })).toBeVisible();
  await expect(sheet(page)).toContainText("Tap a root on the neck to see the shape built on it.");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(help(page)).toBeFocused();
});

test("the button follows the key in every mode, the chart included", async ({ page }) => {
  await open(page);
  for (const mode of ["scale", "chord", "arpeggio", "triads", "intervals", "chart"] as const) {
    await withSession(
      page,
      (s, m) => {
        const c = s.explore.commands;
        if (m === "scale") c.setLens({ type: "scale", scale: "minor-pentatonic" });
        else if (m === "intervals") c.setLens({ type: "intervals", degrees: ["1", "3", "5"] });
        else c.setLens({ type: m === "chart" ? "chord" : m, quality: "maj" });
        c.setChordView(m === "chart" ? "chart" : "neck");
      },
      mode,
    );
    await expect(help(page), mode).toBeVisible();
    expect(await help(page).evaluate((el) => el.previousElementSibling?.getAttribute("aria-label")), mode).toMatch(/^What the (markers|colors) mean/);
  }
});

test.describe("where the toolbar folds into More", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test("the button is in More and not in the info row, and closing the sheet gives More the focus back", async ({ page }) => {
    await open(page);
    await expect(help(page)).toHaveCount(0);
    const more = page.getByRole("button", { name: "More actions" });
    await more.click();
    await help(page).click();
    await expect(sheet(page)).toContainText("minor pentatonic");
    await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(more).toBeFocused();
  });
});

test("a row of a list keeps its name and is described by its line; the everyday rows stay one line", async ({ page }) => {
  await open(page);
  const rail = page.locator(".explore-rail");
  const everyday = rail.locator("[data-types] .op-row").first();
  const low = (await everyday.boundingBox())?.height ?? 0;
  await rail.getByText(/^All 41 scales/).click();
  const row = rail.getByRole("radio", { name: "Dorian", exact: true });
  await expect(row).toHaveAccessibleDescription("Natural minor with 6, not b6. Smooth; funk, jazz and rock.");
  expect((await row.boundingBox())?.height ?? 0).toBeGreaterThan(low);
  await expect(everyday).not.toHaveAttribute("aria-describedby");
  await page.locator(".explore-show").getByRole("radio", { name: "Arpeggio", exact: true }).check();
  await rail.getByText(/^All \d+ types/).click();
  await expect(rail.getByRole("radio", { name: "m7b5", exact: true })).toHaveAccessibleDescription("1, b3, b5, b7: tense. In minor keys, often leads to V.");
});

test("each card of the chord chart has its line", async ({ page }) => {
  await open(page);
  await withSession(page, (s) => {
    s.explore.commands.setLens({ type: "chord", quality: "maj" });
    s.explore.commands.setChordView("chart");
  });
  const card = page.locator('[data-chord-type="m7"]');
  await expect(card).toContainText("Minor chord plus b7. Smooth and mellow; common in soul and funk.");
  await expect(card.locator("[data-box]")).toHaveAccessibleDescription("Minor chord plus b7. Smooth and mellow; common in soul and funk.");
});
