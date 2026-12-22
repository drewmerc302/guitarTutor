import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The chord chart of Explore in a real browser: one box for each chord type of
 * a root, the other shapes of a chord on its card, pressing a box, and the three
 * window sizes of the brief. Pictures are of the screen's own element.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

type Root = { letter: string; accidental: number };
const A: Root = { letter: "A", accidental: 0 };

/** Opens Explore on the chord lens as a chart, with the commands to hear written down. */
async function openChart(page: Page, root: Root | null = A): Promise<void> {
  await openApp(page, { hash: "#/explore" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await withSession(
    page,
    (s, r) => {
      const heard: unknown[][] = [];
      (window as unknown as { __heard: unknown[][] }).__heard = heard;
      const commands = s.explore.commands as unknown as Record<string, (...args: unknown[]) => unknown>;
      for (const name of ["showVoicing", "auditionNote", "auditionLens"]) {
        const original = commands[name] as (...args: unknown[]) => unknown;
        commands[name] = (...args: unknown[]) => {
          heard.push([name, ...args]);
          return original(...args);
        };
      }
      s.explore.commands.setLens(r === null ? { type: "chord", quality: "maj" } : { type: "chord", root: r as never, quality: "maj" });
      s.explore.commands.setChordView("chart");
    },
    root,
  );
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

const heard = (page: Page): Promise<unknown[][]> => page.evaluate(() => (window as unknown as { __heard: unknown[][] }).__heard);
const screen = (page: Page) => page.locator(".explore");
const cards = (page: Page) => page.locator('[aria-label="Chord chart"] > li');

/** How many different left edges the cards have: the columns of the grid. */
const columns = (page: Page): Promise<number> =>
  page.evaluate(() => new Set([...document.querySelectorAll('[aria-label="Chord chart"] > li')].map((li) => Math.round(li.getBoundingClientRect().left))).size);

const WINDOWS = [
  { width: 1180, height: 820, least: 3, most: 4 },
  { width: 1889, height: 1449, least: 5, most: 8 },
  { width: 390, height: 844, least: 1, most: 1 },
] as const;

test.describe("the chord chart", () => {
  for (const { width, height, least, most } of WINDOWS) {
    test(`at ${String(width)} by ${String(height)} it is a grid of boxes that keep their own shape, and nothing scrolls sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openChart(page);
      expect(await cards(page).count()).toBeGreaterThan(20);
      const across = await columns(page);
      expect(across).toBeGreaterThanOrEqual(least);
      expect(across).toBeLessThanOrEqual(most);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      // The kit's large box, as in Strumming: at its own size and its own proportions, not stretched to a cell.
      const boxes = await page.evaluate(() =>
        [...document.querySelectorAll('[aria-label="Chord chart"] svg[data-chord]')].map((svg) => {
          const r = svg.getBoundingClientRect();
          return { size: svg.getAttribute("data-chord"), w: r.width, h: r.height, aw: Number(svg.getAttribute("width")), ah: Number(svg.getAttribute("height")) };
        }),
      );
      expect(boxes.length).toBe(await cards(page).count());
      for (const b of boxes) {
        expect(b.size).toBe("large");
        expect(b.w).toBeCloseTo(b.aw, 0);
        expect(b.h).toBeCloseTo(b.ah, 0);
      }
      // Every card is inside the window across, and the heading of each says its chord.
      const outside = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Chord chart"] > li')].filter((li) => li.getBoundingClientRect().right > window.innerWidth + 0.5).length);
      expect(outside).toBe(0);
      await expect(cards(page).first()).toContainText("A");
    });
  }

  test("at 1180 by 820 and at 390 by 844 it looks as the poster does: A, with its chords in the usual order", async ({ page }) => {
    await openChart(page);
    await expect(screen(page)).toHaveScreenshot("explore-chart.png", SNAPSHOT);
    await page.setViewportSize({ width: 390, height: 844 });
    await openChart(page);
    await expect(screen(page)).toHaveScreenshot("explore-chart-narrow.png", SNAPSHOT);
  });

  test("at 1889 by 1449 it fills the window with boxes of the same size", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await openChart(page);
    await expect(screen(page)).toHaveScreenshot("explore-chart-wide.png", SNAPSHOT);
  });

  test("names the chords in the order of the brief", async ({ page }) => {
    await openChart(page);
    const names = await cards(page).evaluateAll((lis) => lis.map((li) => li.querySelector("h3")?.textContent ?? ""));
    expect(names.slice(0, 11)).toEqual(["A", "Am", "A7", "Am7", "Amaj7", "A6", "Am6", "Asus2", "Asus4", "Adim", "Aaug"]);
  });

  test("redraws for another key note: B flat and F sharp", async ({ page }) => {
    await openChart(page, null);
    for (const [letter, accidental, first] of [["B", -1, "Bb"], ["F", 1, "F#"]] as const) {
      await withSession(page, (s, key) => s.shell.commands.setKey(key as never, "ionian"), { letter, accidental });
      await expect(cards(page).first().locator("h3")).toHaveText(first);
      await expect(cards(page).nth(1).locator("h3")).toHaveText(`${first}m`);
    }
  });

  test("sounds a chord when its box is pressed, marks it, and shows it on the neck from there", async ({ page }) => {
    await openChart(page);
    const minor = page.getByRole("button", { name: /^A minor, open, frets x 0 2 2 1 0, fingers 2 3 1$/ });
    await expect(minor).toHaveAttribute("aria-pressed", "false");
    await minor.click();
    expect((await heard(page)).at(-1)).toEqual(["showVoicing", "m", 0]);
    await expect(minor).toHaveAttribute("aria-pressed", "true");
    // The chart stays: the next chord can be heard at once.
    await expect(cards(page).first()).toBeVisible();
    await page.getByRole("button", { name: "Show on the neck" }).click();
    await expect(page.locator('svg[data-neck="overprint"]')).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    expect(await withSession(page, (s) => ({ ...s.explore.getState().choice, at: s.explore.getState().voicingIndex }))).toEqual({ type: "chord", root: A, quality: "m", at: 0 });
    await page.getByRole("button", { name: "Next voicing" }).click();
    expect(await withSession(page, (s) => s.explore.getState().voicingIndex)).toBe(1);
  });

  test("steps through the shapes of a chord on its card, in neck order, and sounds the one that shows", async ({ page }) => {
    await openChart(page);
    const card = cards(page).nth(1);
    await expect(card).toContainText("1 of 6");
    await expect(card).toContainText("Open shape");
    await expect(card.getByRole("button", { name: "Previous shape of A minor" })).toHaveAttribute("aria-disabled", "true");
    const first = await card.getByRole("button", { name: /^A minor, / }).getAttribute("aria-label");
    await card.getByRole("button", { name: "Next shape of A minor" }).click();
    await expect(card).toContainText("2 of 6");
    expect(await card.getByRole("button", { name: /^A minor, / }).getAttribute("aria-label")).not.toBe(first);
    // Pressing a box is what sounds it; stepping does not.
    expect((await heard(page)).filter((c) => c[0] === "showVoicing")).toEqual([]);
    await card.getByRole("button", { name: /^A minor, / }).click();
    const [, quality, place] = (await heard(page)).at(-1) ?? [];
    expect(quality).toBe("m");
    expect(await withSession(page, (s) => s.explore.getState().voicingIndex)).toBe(place);
    expect(place).not.toBe(0);
    await card.getByRole("button", { name: "Previous shape of A minor" }).click();
    await expect(card).toContainText("1 of 6");
  });

  test("is moved through by keyboard: Tab to a box, Enter or Space to press it", async ({ page }) => {
    await openChart(page);
    const seven = page.getByRole("button", { name: /^A7, open/ });
    await seven.focus();
    await expect(seven).toBeFocused();
    await page.keyboard.press("Enter");
    expect((await heard(page)).at(-1)?.[1]).toBe("7");
    const next = page.getByRole("button", { name: "Next shape of A7", exact: true });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    await page.keyboard.press("Space");
    await expect(cards(page).nth(2)).toContainText("2 of");
  });

  test("is one stop for the keyboard: arrows move between the boxes, Previous and Next come with the box that has the focus", async ({ page }) => {
    await openChart(page);
    const box = (name: RegExp) => page.getByRole("button", { name });
    // Tab from the button above the chart goes to the first box, then its Previous and Next, and then out of the chart.
    await page.getByRole("button", { name: "Show on the neck" }).focus();
    await page.keyboard.press("Tab");
    await expect(box(/^A major, open/)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Previous shape of A major" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Next shape of A major" })).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.closest('[aria-label="Chord chart"]') ?? null)).toBeNull();
    // Back in, shift-Tab lands on the same card.
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("button", { name: "Next shape of A major" })).toBeFocused();
    await box(/^A major, open/).focus();
    await page.keyboard.press("ArrowRight");
    await expect(box(/^A minor, open/)).toBeFocused();
    // Tab from here reaches the Previous of this card, which is the stop now; the first card is out of the Tab order.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Previous shape of A minor" })).toBeFocused();
    await box(/^A minor, open/).focus();
    // Three columns at this width: down goes to the card under, up comes back.
    await page.keyboard.press("ArrowDown");
    await expect(box(/^A major 7, open/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(box(/^A minor, open/)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect(box(/^A6, /)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(box(/^A7, open/)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(box(/^A major, open/)).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(box(/^A major, open/)).toBeFocused();
    await page.keyboard.press("End");
    await expect(box(/^A7alt, /)).toBeFocused();
    await page.keyboard.press("Home");
    await expect(box(/^A major, open/)).toBeFocused();
    // Enter still presses the box that has the focus.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    expect((await heard(page)).at(-1)?.[1]).toBe("m");
  });

  test("at 200% text it keeps a column or more, and nothing is cut or covered", async ({ page }) => {
    for (const size of [{ width: 1180, height: 820 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await openChart(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `the page at ${String(size.width)}`).toBeLessThanOrEqual(0);
      const over = await page.evaluate(() =>
        [...document.querySelectorAll('[aria-label="Chord chart"] *')]
          .filter((el) => !(el instanceof SVGElement))
          .filter((el) => (el as HTMLElement).clientWidth > 0 && (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1)
          .map((el) => `${el.tagName} ${(el.textContent ?? "").slice(0, 24)}`),
      );
      expect(over).toEqual([]);
      const covered = await page.evaluate(() => {
        const rects = [...document.querySelectorAll('[aria-label="Chord chart"] > li')].map((li) => li.getBoundingClientRect());
        return rects.some((a, i) => rects.slice(i + 1).some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
      });
      expect(covered).toBe(false);
    }
  });
});
