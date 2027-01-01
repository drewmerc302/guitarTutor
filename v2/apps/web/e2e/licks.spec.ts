import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { audit } from "./support/controls";
import { clippedText, settled, sideways, smallTargets, textOutOfControls } from "./support/layout";

/** The pages with short things to play: the licks, and the exercises. */

const go = (page: Page, name: string) => page.locator('[data-part="transport"]').getByRole("button", { name, exact: true });
const pick = (page: Page, group: string, name: string) => page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
const ring = (page: Page) => page.locator('[data-part="solo-ring"][visibility="visible"]');

/** All of it is in the window, no text is cut, and the controls keep to their rules. */
async function fits(page: Page, view: "licks" | "technique", where: string, touch = false): Promise<void> {
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), where).toBeLessThanOrEqual(0);
  expect(await sideways(page), where).toBe(0);
  expect(await clippedText(page, ".riff"), where).toEqual([]);
  expect(await textOutOfControls(page), where).toEqual([]);
  if (touch) expect(await smallTargets(page, `[data-view="${view}"]`), where).toEqual([]);
  const { density, goes, ...faults } = await audit(page, `[data-view="${view}"]`);
  expect(density, where).toBe(touch ? "touch" : "mouse");
  expect(goes, where).toHaveLength(1);
  for (const [rule, found] of Object.entries(faults)) expect(found, `${where}: ${rule}`).toEqual([]);
}

test("a lick is played on the neck and the tab, then back by the player, and taken to the band", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openApp(page, { hash: "#/practice/licks" });
  await fits(page, "licks", "a lick on a desk");
  await page.getByRole("button", { name: "Low and slow" }).click();
  await pick(page, "After the guitar", "Take turns");
  await withSession(page, (s) => s.licks.commands.setTempo(200));
  await go(page, "Start").click();
  await expect(ring(page)).toHaveCount(1, { timeout: 20_000 });
  // The licks fold away, and the mark goes along the tab.
  await expect(page.locator('[data-part="licks"]')).toHaveCount(0);
  const marker = page.locator('[data-part="riff-marker"]');
  const before = await marker.getAttribute("style");
  await expect.poll(() => marker.getAttribute("style")).not.toBe(before);
  await expect(page.locator('[data-part="turn"]')).toContainText("Your turn");
  await page.keyboard.press("Space");
  await expect(go(page, "Start")).toBeVisible();
  await pick(page, "Play", "A solo");
  await page.getByRole("button", { name: "Change the licks" }).click();
  await fits(page, "licks", "a solo on a desk");
  await pick(page, "Play", "One lick");
  await page.getByRole("button", { name: "Jam with it" }).click();
  await expect(page).toHaveURL(/#\/practice\/jam$/);
  await expect(page.locator('[data-part="turn"]')).toContainText("Low and slow: the ring");
});

test("an exercise keeps the speed it was clean at, and the five in a row fit a tablet", async ({ page }) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.documentElement.setAttribute("data-density", "touch")));
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/practice/technique" });
  await fits(page, "technique", "the exercises on a tablet", true);
  await page.getByRole("button", { name: "Clean: 4 faster" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("One finger a fret, 74 bpm");
  await withSession(page, (s) => s.flush());
  await page.reload();
  await expect(page.locator('[data-part="speed"]')).toContainText("Clean so far: 70 bpm");
  await page.getByRole("button", { name: /Bend to the note/ }).click();
  await fits(page, "technique", "a bend on a tablet", true);
  await pick(page, "Play", "Five in a row");
  await fits(page, "technique", "a row on a tablet", true);
  await go(page, "Start").click();
  await expect(ring(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('[data-part="turn"]')).toContainText("left");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Practice" }).click();
  await expect(page.locator(".hub-card").first()).toBeVisible();
  expect(await withSession(page, (s) => s.technique.getState().playing)).toBe("no");
});
