import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The root row and the grouped types of Explore (UX-09b), the answer to a
 * chord, and the chart's first box on a phone (UX-12n), in a real browser.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const rail = (page: Page) => page.locator(".explore-rail");
const pressed = (page: Page, legend: string) => page.getByRole("group", { name: legend }).locator('button[aria-pressed="true"]');

async function open(page: Page): Promise<void> {
  await openApp(page, { hash: "#/explore" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test("a root is one tap and the type stays: C sharp m7, then D, gives D m7", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "Chord" }).check();
  await page.getByRole("group", { name: "Root" }).getByRole("button", { name: "C#", exact: true }).click();
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: "m7", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "C#m7" })).toBeVisible();
  await page.getByRole("group", { name: "Root" }).getByRole("button", { name: "D", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Dm7" })).toBeVisible();
  await expect(pressed(page, "Type")).toHaveText("m7");
  await expect(page.getByRole("button", { name: /^Root: / })).toHaveCount(0);
  await expect(rail(page)).toHaveScreenshot("rail-chord.png", SNAPSHOT);
});

test("the everyday scales are one tap each, named major and natural minor, and the rest is under headings", async ({ page }) => {
  await open(page);
  const scale = page.getByRole("group", { name: "Scale" });
  await expect(scale.getByRole("button")).toHaveText(["Major", "Natural minor", "Minor pentatonic", "Major pentatonic", "Blues"]);
  await scale.getByRole("button", { name: "Natural minor" }).click();
  await expect(page.locator(".explore-detail h2")).toHaveText(/^A natural minor/);
  await page.getByText(/^All 41 scales/).click();
  await expect(page.getByRole("group", { name: "Modes of the major scale" })).toBeVisible();
  await page.getByRole("group", { name: "Modes of the major scale" }).getByRole("button", { name: "Dorian" }).click();
  await expect(pressed(page, "Modes of the major scale")).toHaveText("Dorian");
  await expect(page.locator("body")).not.toContainText(/Aeolian/);
});

test("the answer to a chord is its name in wood type, a box about 180 px tall, 1 of N, and the way to all N shapes", async ({ page }) => {
  await open(page);
  await withSession(page, (s) => void s.explore.commands.setLens({ type: "chord", quality: "m7" }));
  const answer = page.getByRole("region", { name: "Voicings" });
  await expect(answer.getByRole("heading", { level: 3, name: "Am7" })).toBeVisible();
  const box = await answer.locator("svg[data-chord]").first().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(170);
  expect(box?.height ?? 0).toBeLessThanOrEqual(200);
  await expect(answer).toContainText(/1 of \d+/);
  await answer.getByRole("button", { name: "Next voicing" }).click();
  await expect(answer).toContainText(/2 of \d+/);
  await answer.getByText(/^See all \d+ shapes/).click();
  await answer.getByRole("button", { name: /^Shape, 1 of / }).click();
  await expect(answer).toContainText(/1 of \d+/);
  await expect(answer).toHaveScreenshot("answer.png", SNAPSHOT);
});

test("All 30 types opens the chart, and the rail has the one way back to the neck", async ({ page }) => {
  await open(page);
  await withSession(page, (s) => void s.explore.commands.setLens({ type: "chord", quality: "maj" }));
  await page.getByRole("button", { name: /^All \d+ types$/ }).click();
  await expect(page.getByRole("list", { name: "Chord chart" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show on the neck" })).toHaveCount(1);
  await page.getByRole("button", { name: "Show on the neck" }).click();
  await expect(page.getByRole("list", { name: "Chord chart" })).toHaveCount(0);
});

test("on a phone the chart's first box is on the first screen, under one line of instruction", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await withSession(page, (s) => {
    s.explore.commands.setLens({ type: "chord", quality: "maj" });
    s.explore.commands.setChordView("chart");
    s.shell.commands.dismissToast();
  });
  const first = page.locator("[data-box]").first();
  await expect(first).toBeVisible();
  const b = (await first.boundingBox()) ?? { y: 9999, height: 0 };
  expect(b.y + b.height, "the whole first box is above the bar of places").toBeLessThanOrEqual(844 - 60);
  await expect(page.locator(".explore-chart-lead")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Show on the neck" })).toHaveCount(1);
  // The everyday chord types lead the chart.
  const names = await page.locator(".explore-chart-name").allTextContents();
  expect(names.slice(0, 7)).toEqual(["A", "Am", "A7", "Am7", "Amaj7", "Asus4", "Adim"]);
});

test("each group of roots and types is one tab stop, and the arrow keys move inside it", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "Chord", exact: true }).check();
  for (const legend of ["Root", "Type"]) {
    const group = page.getByRole("group", { name: legend });
    const stops = await group.locator("button").evaluateAll((bs) => bs.filter((b) => (b as HTMLElement).tabIndex === 0).length);
    expect(stops, `${legend}: one tab stop`).toBe(1);
    const on = group.locator('button[aria-pressed="true"]');
    await on.focus();
    const first = await on.textContent();
    await page.keyboard.press("ArrowRight");
    expect(await page.evaluate(() => document.activeElement?.textContent), `${legend}: the arrow moves to the next`).not.toBe(first);
    expect(await page.evaluate(() => document.activeElement?.closest("fieldset")?.querySelector("legend")?.textContent)).toBe(legend);
    await page.keyboard.press("ArrowLeft");
    await expect(on).toBeFocused();
    await page.keyboard.press("End");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-pressed"))).toBe("false");
    await page.keyboard.press("Home");
    expect(await group.locator("button").first().evaluate((b) => b === document.activeElement)).toBe(true);
    // Tab leaves the group.
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest("fieldset")?.querySelector("legend")?.textContent)).not.toBe(legend);
  }
});

test("the rail's focus rings are whole inside its own scroll: 6 px of room on every side", async ({ page }) => {
  await open(page);
  const found = await page.locator(".explore-rail").first().evaluate((rail) => {
    const style = getComputedStyle(rail);
    const pad = ["Top", "Left", "Right", "Bottom"].map((side) => parseFloat(style[`padding${side}` as "paddingTop"]));
    return { scrolls: style.overflowY !== "visible", pad };
  });
  expect(found.scrolls).toBe(true);
  for (const p of found.pad) expect(p).toBeGreaterThanOrEqual(6);
});

test("on a phone a focused control is scrolled clear of the bottom bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const margin = await page.getByRole("group", { name: "Root" }).locator("button").first().evaluate((b) => parseFloat(getComputedStyle(b).scrollMarginBottom));
  expect(margin).toBeGreaterThanOrEqual(80);
  await page.getByRole("button", { name: "None", exact: true }).focus();
  const clear = await page.evaluate(() => {
    const bar = document.querySelector("nav[aria-label=Main]")?.getBoundingClientRect();
    const at = document.activeElement?.getBoundingClientRect();
    return bar !== undefined && at !== undefined ? bar.top - at.bottom : -1;
  });
  expect(clear).toBeGreaterThanOrEqual(0);
});
