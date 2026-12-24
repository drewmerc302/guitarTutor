import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The root row and the grouped types of Explore (UX-09b), the answer to a
 * chord, and the chart's first box on a phone (UX-12n), in a real browser.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const rail = (page: Page) => page.locator(".explore-rail");
const pressed = (page: Page, label: string) => page.getByRole("radiogroup", { name: label }).locator('[aria-checked="true"]');

async function open(page: Page): Promise<void> {
  await openApp(page, { hash: "#/explore" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test("a root is one tap and the type stays: C sharp m7, then D, gives D m7", async ({ page }) => {
  await open(page);
  await page.getByRole("radio", { name: "Chord" }).check();
  await page.getByRole("radiogroup", { name: "Root" }).getByRole("radio", { name: "C#", exact: true }).click();
  await page.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name: "m7", exact: true }).click();
  // The chord's name is in the toolbar over the neck (DX-05), the shape on the neck.
  const answer = page.getByRole("group", { name: "Voicings" });
  await expect(answer).toContainText("C#m7");
  await page.getByRole("radiogroup", { name: "Root" }).getByRole("radio", { name: "D", exact: true }).click();
  await expect(answer).toContainText("Dm7");
  await expect(pressed(page, "Type")).toHaveText("m7");
  await expect(page.getByRole("button", { name: /^Root: / })).toHaveCount(0);
  await expect(rail(page)).toHaveScreenshot("rail-chord.png", SNAPSHOT);
});

test("the everyday scales are one tap each, named major and natural minor, and the rest is under headings", async ({ page }) => {
  await open(page);
  // A scale list is one choice: a radio group of rows (DX-05), the arrow keys moving along it and choosing.
  const scale = page.getByRole("radiogroup", { name: "Scale" });
  await expect(scale.getByRole("radio")).toHaveText(["Major", "Natural minor", "Minor pentatonic", "Major pentatonic", "Blues"]);
  await scale.getByRole("radio", { name: "Natural minor" }).click();
  await expect(page.locator(".explore-toolbar h2")).toHaveText(/^A natural minor/);
  await page.keyboard.press("ArrowDown");
  await expect(scale.getByRole("radio", { name: "Minor pentatonic" })).toBeFocused();
  await expect(scale.getByRole("radio", { name: "Minor pentatonic" })).toHaveAttribute("aria-checked", "true");
  await page.getByText(/^All 41 scales/).click();
  const modes = page.getByRole("radiogroup", { name: "Modes of the major scale" });
  await expect(modes).toBeVisible();
  await modes.getByRole("radio", { name: "Dorian" }).click();
  await expect(modes.locator('[aria-checked="true"]')).toHaveAccessibleName("Dorian");
  await expect(page.locator("body")).not.toContainText(/Aeolian/);
});

/**
 * DX-05 and DX-06: the answer is in the toolbar over the neck, one row high, and the neck draws the shape; the 180 px
 * box beside it (UX-09a) would make the toolbar's height depend on the lens and move the neck. All the shapes, each a
 * box, are in a sheet.
 */
test("the answer to a chord is its name and 1 of N in the toolbar, the shape on the neck, and the way to all N shapes in a sheet", async ({ page }) => {
  await open(page);
  await withSession(page, (s) => void s.explore.commands.setLens({ type: "chord", quality: "m7" }));
  const answer = page.getByRole("group", { name: "Voicings" });
  await expect(answer).toContainText("Am7");
  await expect(answer.locator("svg[data-chord]")).toHaveCount(0);
  const toolbar = await page.locator(".explore-toolbar").boundingBox();
  const neck = await page.locator(".explore-neck").boundingBox();
  expect((toolbar?.y ?? 0) + (toolbar?.height ?? 0), "in the toolbar over the neck").toBeLessThanOrEqual((neck?.y ?? 0) + 0.5);
  const n = await withSession(page, (s) => s.explore.getState().voicings.length);
  await expect(answer).toContainText(`1 of ${String(n)}`);
  await answer.getByRole("button", { name: "Next voicing" }).click();
  await expect(answer).toContainText(`2 of ${String(n)}`);
  await answer.getByRole("button", { name: `See all ${String(n)} shapes` }).click();
  const sheet = page.getByRole("dialog", { name: `All ${String(n)} shapes` });
  const shapes = sheet.getByRole("list", { name: "All shapes" }).getByRole("button");
  await expect(shapes).toHaveCount(n);
  // The name of a shape is the text alternative of its diagram, which says which shape it is and how it is fingered (1.1.1).
  for (let i = 0; i < n; i++) {
    await expect(shapes.nth(i)).toHaveAccessibleName(new RegExp(`^Shape, ${String(i + 1)} of ${String(n)}: string \\d`));
    await expect(shapes.nth(i)).toHaveAttribute("aria-pressed", i === 1 ? "true" : "false");
  }
  await shapes.first().click();
  await expect(answer).toContainText(`1 of ${String(n)}`);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(answer).toHaveScreenshot("answer.png", SNAPSHOT);
});

test("All 30 types opens the chart, and the rail has the one way back to the neck", async ({ page }) => {
  await open(page);
  await withSession(page, (s) => void s.explore.commands.setLens({ type: "chord", quality: "maj" }));
  await page.getByRole("button", { name: /^All \d+ types$/ }).click();
  await expect(page.getByRole("list", { name: "Chord chart" })).toBeVisible();
  // a11y gate finding 10: the change of the whole main column is said.
  await expect(page.getByRole("main").getByRole("status")).toHaveText(/^Chart of all \d+ chord types of A$/);
  await expect(page.getByRole("button", { name: "Show on the neck" })).toHaveCount(1);
  await page.getByRole("button", { name: "Show on the neck" }).click();
  await expect(page.getByRole("list", { name: "Chord chart" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("A chord on the neck");
});

// a11y gate finding 4: the key, the root and the chord type are each one choice, a radio group like the scale list: one
// stop for Tab, the chosen chip; the arrow keys, Home and End move to a chip and choose it.
test("each group of roots and types is a radio group with one tab stop, and the arrow keys move and choose", async ({ page }) => {
  await open(page);
  const inGroup = (): Promise<string | null | undefined> => page.evaluate(() => document.activeElement?.closest('[role="radiogroup"]')?.getAttribute("aria-label"));
  for (const [lens, labels] of [
    ["Scale", ["Key"]],
    ["Chord", ["Root", "Type"]],
  ] as const) {
    await page.locator(".explore-show").getByRole("radio", { name: lens, exact: true }).check();
    for (const label of labels) {
      const group = page.getByRole("radiogroup", { name: label });
      const chips = group.getByRole("radio");
      const stops = await chips.evaluateAll((bs) => bs.filter((b) => (b as HTMLElement).tabIndex === 0).length);
      expect(stops, `${label}: one tab stop`).toBe(1);
      const on = group.locator('[aria-checked="true"]');
      await expect(on).toHaveAttribute("tabindex", "0");
      const first = (await on.textContent()) ?? "";
      await on.focus();
      await page.keyboard.press("ArrowRight");
      const next = await page.evaluate(() => document.activeElement?.textContent ?? "");
      expect(next, `${label}: the arrow moves to the next`).not.toBe(first);
      expect(await inGroup()).toBe(label);
      await expect(group.locator('[aria-checked="true"]'), `${label}: and chooses it`).toHaveText(next);
      await expect(group.locator('[aria-checked="true"]')).toBeFocused();
      await page.keyboard.press("ArrowLeft");
      await expect(group.locator('[aria-checked="true"]')).toHaveText(first);
      await page.keyboard.press("End");
      await expect(chips.last()).toBeFocused();
      await expect(chips.last()).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Home");
      await expect(chips.first()).toBeFocused();
      await expect(chips.first()).toHaveAttribute("aria-checked", "true");
      // Tab leaves the group.
      await page.keyboard.press("Tab");
      expect(await inGroup()).not.toBe(label);
    }
  }
});

// DX-10 reverses CX-01a: a rail taller than the window scrolls by itself, so the page never does (04 section 3.1). Its padding keeps a focus ring whole inside it.
test("the rail scrolls by itself, no taller than the window under the top bar, and a focus ring inside it is whole", async ({ page }) => {
  await open(page);
  const found = await page.locator(".explore-rail").first().evaluate((rail) => {
    const style = getComputedStyle(rail);
    const top = document.querySelector(".shell-top")?.getBoundingClientRect().bottom ?? 0;
    return { overflow: style.overflowY, bottom: rail.getBoundingClientRect().bottom, room: window.innerHeight - top, height: rail.getBoundingClientRect().height, padLeft: parseFloat(style.paddingLeft), padTop: parseFloat(style.paddingTop) };
  });
  expect(found.overflow).toBe("auto");
  expect(found.height).toBeLessThanOrEqual(found.room + 0.5);
  expect(found.bottom).toBeLessThanOrEqual(820 + 0.5);
  // The focus ring: 2 px drawn 2 px outside a control, inside the rail's padding.
  expect(Math.min(found.padLeft, found.padTop)).toBeGreaterThanOrEqual(4);
  const key = page.getByRole("radiogroup", { name: "Key" }).getByRole("radio", { name: "C", exact: true });
  await key.focus();
  const ring = await key.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const rail = (el.closest(".explore-rail") as HTMLElement).getBoundingClientRect();
    const out = parseFloat(getComputedStyle(el).outlineOffset) + parseFloat(getComputedStyle(el).outlineWidth);
    return { left: r.left - out - rail.left, top: r.top - out - rail.top };
  });
  expect(ring.left, "the ring inside the rail on the left").toBeGreaterThanOrEqual(0);
  expect(ring.top, "and at the top").toBeGreaterThanOrEqual(0);
});
