import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, scaleOf, type FitReport } from "./support/fit";

/**
 * The fit rule on Practice (04 section 3.1, CX-04a and CX-09): the neck, the drill's tab and the control bar are in
 * the window together with no page scroll, and nothing in them is smaller than 16 x S px. The bar is one row: Start,
 * minus 5, the tempo, plus 5, Tap, then Speed up by itself, Count-in, Click and Open in Play (from 1000 px wide) or
 * More. The title block is one line. On large windows the settings are a column beside the neck and tab, the whole
 * page is in the window, and what is left of the height is shared above and below.
 */
test.use({ deviceScaleFactor: 1 });

const PARTS = {
  neck: '[data-screen="practice"] svg[data-neck="overprint"]',
  tab: '[data-screen="practice"] .op-ribbon',
  controls: '[data-screen="practice"] [data-part="transport"]',
};

/**
 * `columns`: the settings beside the neck (S above 1: 1440 x 900 is 1.08); `wide`: and in two columns (1400 px or more
 * of the page at S); `inline`: the bar has 920 px of its own or more, so Speed up by itself to Open in Play are in its
 * row, else in More; `short`: the window cannot hold the neck at its least, the tab and the bar (see the test).
 */
const SIZES = [
  { width: 1000, height: 510, scale: 1, inline: true, columns: false, wide: false, short: true },
  { width: 744, height: 1000, scale: 1, inline: false, columns: false, wide: false, short: false },
  { width: 1194, height: 690, scale: 1, inline: true, columns: false, wide: false, short: false },
  { width: 1440, height: 900, scale: 1.08, inline: false, columns: true, wide: false, short: false },
  { width: 1470, height: 830, scale: 1, inline: true, columns: false, wide: false, short: false },
  { width: 1920, height: 1460, scale: 1.6, inline: false, columns: true, wide: false, short: false },
  { width: 2560, height: 1440, scale: 1.73, inline: false, columns: true, wide: true, short: false },
  { width: 3840, height: 1460, scale: 1.75, inline: true, columns: true, wide: true, short: false },
] as const;

async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash: "#/practice" });
  await expect(page.locator('[data-part="drill-name"]')).toBeVisible();
  await expect(page.locator(PARTS.tab).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The neck and the tab are drawn from the first frame; the room is measured after it.
  await page.waitForTimeout(250);
}

/**
 * The labels in the markers shrink with the strings below 30 px apart (CX-03, the neck's own rule), so at the least spacing
 * they are 15 px: the one text of the three parts that is allowed to be under 16 x S.
 */
const isMarkerLabel = (line: string): boolean => /^small text (b|#)?[1-7]: 1[45](\.\d)? \(least/.test(line);

const box = async (at: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await at.boundingBox();
  if (b === null) throw new Error("not drawn");
  return b;
};
const middle = (b: { y: number; height: number }): number => b.y + b.height / 2;
const transport = (page: Page): Locator => page.locator('[data-screen="practice"] [data-part="transport"]');

for (const { width, height, scale, inline, columns, wide, short } of SIZES) {
  // The three large windows show the whole page; the others may scroll to their settings.
  const whole = width >= 1920;
  test.describe(`${String(width)}x${String(height)}`, () => {
    test(`the neck, the tab and the control bar are in the window${whole ? " and so is the whole page" : ""}, with nothing under 16 x S px`, async ({ page }) => {
      await open(page, width, height);
      expect(await scaleOf(page)).toBe(scale);
      await page.evaluate(() => window.scrollTo(0, 0));
      const report: FitReport = await fitOf(page, PARTS);
      const found = misfits(report, ["neck", "tab", "controls"]).filter((m) => !isMarkerLabel(m));
      // Settings and details may scroll below; what is played from may not. On the three large windows the whole page is in the window.
      const wanted = whole ? found : found.filter((m) => !m.startsWith("the page scrolls down"));
      // 1000 x 510 cannot hold the three whole (the shortfall is pinned below): the tab ends 28 px under the window, and nothing else is out.
      expect(wanted).toEqual(short ? ["tab: ends at 538 px of 510 (984 of 1000 across)"] : []);
    });

    test("the control bar is one row, with its own controls in it", async ({ page }) => {
      await open(page, width, height);
      const bar = transport(page);
      const names: (string | RegExp)[] = [/^Start /, /^\u22125 bpm slower/, "Tempo in beats per minute", /^\+5 bpm faster/, "Tap"];
      const row = [
        bar.getByRole("button", { name: names[0] as RegExp }),
        bar.getByRole("button", { name: names[1] as RegExp }),
        bar.getByRole("textbox", { name: names[2] as string }),
        bar.getByRole("button", { name: names[3] as RegExp }),
        bar.getByRole("button", { name: "Tap", exact: true }),
      ];
      const rest = inline
        ? [bar.getByRole("button", { name: /^Speed up by itself:/ }), bar.getByRole("checkbox", { name: /Count-in/ }), bar.getByRole("checkbox", { name: /^Click/ }), bar.getByRole("button", { name: "Open in Play" })]
        : [bar.getByRole("button", { name: /^More/ })];
      const middles: number[] = [];
      let last = -1;
      for (const at of [...row, ...rest]) {
        const b = await box(at);
        middles.push(middle(b));
        // In order, left to right, none over another.
        expect(b.x, "left to right").toBeGreaterThanOrEqual(last - 0.5);
        last = b.x + b.width;
      }
      // One row, at every size: the row's own controls share a line, and the bar is one row high.
      expect(Math.max(...middles) - Math.min(...middles), "one row").toBeLessThanOrEqual(14 * scale);
      expect((await box(bar)).height, "the bar is one row high").toBeLessThanOrEqual(84 * scale);
      expect(last, "the row is inside the bar").toBeLessThanOrEqual((await box(bar)).x + (await box(bar)).width + 0.5);
      expect(last, "the row is inside the window").toBeLessThanOrEqual(width + 0.5);
    });

    test(`${inline ? "Speed up by itself, Count-in, Click and Open in Play are in the bar" : "they are in More, where the bar has under 920 px of its own"}`, async ({ page }) => {
      await open(page, width, height);
      const bar = transport(page);
      if (inline) {
        await expect(bar.getByRole("button", { name: /^More/ })).toHaveCount(0);
        for (const name of [/^Speed up by itself:/, /^Open in Play$/]) await expect(bar.getByRole("button", { name })).toBeVisible();
        await expect(bar.getByRole("checkbox", { name: /Count-in/ })).toBeVisible();
        await expect(bar.getByRole("checkbox", { name: /^Click/ })).toBeVisible();
      } else {
        await expect(bar.getByRole("button", { name: /^Open in Play$/ })).toHaveCount(0);
        await bar.getByRole("button", { name: /^More/ }).click();
        const sheet = page.getByRole("dialog", { name: "More" });
        await expect(sheet.getByRole("button", { name: /^Speed up by itself:/ })).toBeVisible();
        await expect(sheet.getByRole("checkbox", { name: /Count-in/ })).toBeVisible();
        await expect(sheet.getByRole("checkbox", { name: /^Click/ })).toBeVisible();
        await expect(sheet.getByRole("button", { name: "Open in Play" })).toBeVisible();
        await page.keyboard.press("Escape");
      }
    });

    // Nothing of the three is under another: the bar numbers row and the six lines of the tab, with their digits, are above the bar, the neck is above the tab, and nothing is cut off the tab.
    const parts = async (page: Page): Promise<{ neck: number; tabTop: number; tabBottom: number; barTop: number; clipped: string }> => {
      const neck = await box(page.locator(PARTS.neck));
      const tab = await box(page.locator(PARTS.tab));
      const bar = await box(transport(page));
      const clipped = await page.evaluate((sel) => {
        for (let e: HTMLElement | null = document.querySelector<HTMLElement>(sel); e !== null && !e.classList.contains("practice"); e = e.parentElement) {
          const o = getComputedStyle(e);
          if (o.overflowY !== "visible" && e.classList.contains("practice-preview")) return "the tab's wrapper clips it";
          if (e.classList.contains("practice-preview") && e.getBoundingClientRect().height < (document.querySelector(sel)?.getBoundingClientRect().height ?? 0) - 0.5) return "the tab's wrapper is lower than the tab";
        }
        return "";
      }, PARTS.tab);
      return { neck: neck.y + neck.height, tabTop: tab.y, tabBottom: tab.y + tab.height, barTop: bar.y, clipped };
    };
    if (!short) {
      test("nothing is under another: the neck is above the tab, and the tab (bar numbers, six lines, digits) is above the bar", async ({ page }) => {
        await open(page, width, height);
        await page.evaluate(() => window.scrollTo(0, 0));
        const p = await parts(page);
        expect(p.clipped, "the tab is whole").toBe("");
        expect(p.neck, "the neck ends above the tab").toBeLessThanOrEqual(p.tabTop + 1);
        expect(p.tabBottom, "the tab ends above the bar").toBeLessThanOrEqual(p.barTop + 1);
      });
    } else {
      // 1000 x 510: the shell's bar is 60 px, the neck at its least 220, the tab 203, the bar 57: 540 px at the least with no title line at all, in a window 510 high.
      test(`the window is too low to hold them (the tab ends ${String(85)} px under the bar's top); nothing is cut, and the tab is above the bar once the page is scrolled by that much`, async ({ page }) => {
        await open(page, width, height);
        await page.evaluate(() => window.scrollTo(0, 0));
        const p = await parts(page);
        expect(p.clipped, "the tab is whole, not cropped").toBe("");
        expect(p.neck, "the neck ends above the tab").toBeLessThanOrEqual(p.tabTop + 1);
        const shortfall = Math.round(p.tabBottom - p.barTop);
        expect(shortfall, "the shortfall").toBe(85);
        await page.evaluate((by) => window.scrollTo(0, by), shortfall);
        const after = await parts(page);
        expect(after.tabBottom, "scrolled, the tab ends above the bar").toBeLessThanOrEqual(after.barTop + 1);
      });
    }

    test("the title block is one line: the label, the title, Change, the notes and bars, today and History", async ({ page }) => {
      await open(page, width, height);
      const parts = [
        page.locator(".practice-caption"),
        page.locator('[data-part="drill-name"]'),
        page.getByRole("button", { name: /^Change drill/ }),
        page.locator(".practice-exercise-size"),
        page.locator('[data-part="today"]'),
        page.locator('[data-part="history-link"]'),
      ];
      const middles: number[] = [];
      for (const at of parts) {
        await expect(at).toBeVisible();
        middles.push(middle(await box(at)));
      }
      expect(Math.max(...middles) - Math.min(...middles), "one line").toBeLessThanOrEqual(18 * scale);
      expect((await box(page.locator(".practice-head"))).height, "the head is one line high").toBeLessThanOrEqual(60 * scale);
    });

    if (!columns) {
      test("the settings keep room under them: nothing hides under the bar when the page is scrolled to its end", async ({ page }) => {
        await open(page, width, height);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const bar = await box(transport(page));
        for (const at of [page.getByText("Hammer-ons and pull-offs", { exact: true }), page.getByRole("button", { name: "Save to library" })]) {
          const b = await box(at);
          expect(b.y + b.height, "ends above the bar").toBeLessThanOrEqual(bar.y + 0.5);
        }
        await page.getByText("Hammer-ons and pull-offs", { exact: true }).scrollIntoViewIfNeeded();
        const b = await box(page.getByText("Hammer-ons and pull-offs", { exact: true }));
        expect(b.y + b.height).toBeLessThanOrEqual(bar.y + 0.5);
      });
    } else {
      test("the settings are a column beside the neck and the tab, all in the window", async ({ page }) => {
        await open(page, width, height);
        const neck = await box(page.locator(PARTS.neck));
        const tab = await box(page.locator(PARTS.tab));
        for (const at of [page.getByText("Labels", { exact: true }), page.locator('[data-part="how-to-play"] h2'), page.getByRole("button", { name: "Save to library" }), page.getByText("Hammer-ons and pull-offs", { exact: true })]) {
          const b = await box(at);
          expect(b.x, "beside the neck").toBeGreaterThanOrEqual(neck.x + neck.width - 0.5);
          expect(b.x, "beside the tab").toBeGreaterThanOrEqual(tab.x + tab.width - 0.5);
          if (whole) expect(b.y + b.height, "in the window").toBeLessThanOrEqual(height + 0.5);
          expect(b.x + b.width, "in the window").toBeLessThanOrEqual(width + 0.5);
        }
        // The bar is under the neck and the tab, not under the settings.
        const bar = await box(transport(page));
        expect(bar.x + bar.width).toBeLessThanOrEqual(neck.x + neck.width + 3);
        // On the widest windows the column is two columns: Pattern and Accents side by side.
        const pattern = await box(page.getByLabel("Pattern", { exact: true }));
        const accents = await box(page.getByLabel("Accents", { exact: true }));
        if (wide) {
          expect(Math.abs(pattern.y - accents.y), "side by side").toBeLessThanOrEqual(2);
          expect(accents.x).toBeGreaterThan(pattern.x + pattern.width - 1);
        } else {
          expect(accents.y, "one under the other").toBeGreaterThan(pattern.y + pattern.height - 1);
        }
      });

      test(whole ? "what is left of the height is shared above and below the head, the neck and the bar" : "the page scrolls to its settings, and the bar stays under the tab, in the window", async ({ page }) => {
        if (!whole) {
          await open(page, width, height);
          const bar = await box(transport(page));
          expect(bar.y + bar.height).toBeLessThanOrEqual(height + 0.5);
          return;
        }
        await open(page, width, height);
        const top = (await box(page.locator(".shell-top"))).y + (await box(page.locator(".shell-top"))).height;
        const head = await box(page.locator(".practice-head"));
        const bar = await box(transport(page));
        const settings = await box(page.locator('[data-part="how-to-play"]'));
        const above = head.y - top;
        const below = height - Math.max(bar.y + bar.height, settings.y + settings.height);
        expect(Math.abs(above - below), `above ${String(Math.round(above))}, below ${String(Math.round(below))}`).toBeLessThanOrEqual(8 * scale);
      });
    }
  });
}

test.describe("the tab keeps its size", () => {
  test("at 1920x1460 the tab shows fewer bars at full size, not the same bars smaller: its digits stay the size they are at S", async ({ page }) => {
    await open(page, 1920, 1460);
    const digit = await page.locator(`${PARTS.tab} svg text`).first().evaluate((el) => {
      const m = (el as SVGGraphicsElement).getScreenCTM();
      return Number.parseFloat(getComputedStyle(el).fontSize) * (m === null ? 1 : Math.hypot(m.a, m.b));
    });
    expect(digit).toBeGreaterThanOrEqual(16 * 1.6 - 0.5);
  });
});

test.describe("the keys drill", () => {
  for (const { width, height } of [
    { width: 1194, height: 690 },
    { width: 1470, height: 830 },
    { width: 1920, height: 1460 },
  ]) {
    test(`${String(width)}x${String(height)}: the key's name, the neck, the tab and the bar are in the window`, async ({ page }) => {
      await open(page, width, height);
      await withSession(page, (s) => s.practice.commands.changeDrill("keys"));
      await expect(page.locator(".practice-keyname-now")).toBeVisible();
      await expect(page.locator(PARTS.tab).first()).toBeVisible();
      await page.waitForTimeout(250);
      await page.evaluate(() => window.scrollTo(0, 0));
      const found = misfits(await fitOf(page, PARTS), ["neck", "tab", "controls"]);
      expect(width > 1470 ? found.filter((m) => !isMarkerLabel(m)) : found.filter((m) => !m.startsWith("the page scrolls down") && !isMarkerLabel(m))).toEqual([]);
    });
  }
});
