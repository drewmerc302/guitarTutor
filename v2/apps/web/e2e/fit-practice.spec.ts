import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { audit, INSTRUMENTS } from "./support/controls";
import { fitOf, misfits, scaleOf, type FitReport } from "./support/fit";

/**
 * The fit rule on Practice (04 section 3.1) in the dense layout (section 3.2, DX-01, DX-02, DX-08): the neck, the
 * drill's tab and the transport are in the window together with no page scroll, at every size and for the mouse and
 * the touch density alike. The music's labels are at least 16 x S px; the chrome has the fixed sizes of its density.
 * From about 1250 px wide the picker and the settings are a rail on the left (Pattern and Accents share a row, Rhythm
 * is a field, Open in Play is there), the neck comes first, the tab under it and the transport at the bottom in one
 * row; under that the rail folds away and the settings are under the neck and the tab, as before, so that the iPads
 * keep the neck's room. Content starts right under the top bar.
 */
test.use({ deviceScaleFactor: 1 });

const PARTS = {
  neck: '[data-screen="practice"] svg[data-neck="overprint"]',
  tab: '[data-screen="practice"] .op-ribbon',
  controls: '[data-screen="practice"] [data-part="transport"]',
};

/** The sizes of the density (DX-02), in pixels: the top bar, the rail, a control, a list row, Go and control text. */
const DENSITY = {
  mouse: { top: 44, rail: 236, control: 32, row: 28, large: 32, text: 14 },
  touch: { top: 52, rail: 272, control: 44, row: 44, large: 56, text: 16 },
} as const;
type Density = keyof typeof DENSITY;
const DENSITIES = ["mouse", "touch"] as const;

/** Under this width the rail folds away (DX-08). */
const RAIL_AT = 1250;

/**
 * The fit sizes of 3.1 and the scale S at each. `share` is the least share of the window the neck's drawing takes,
 * with a mouse: at the iPad sizes, where the rail folds away, no less than the app had before the dense pass (44 and
 * 48 percent, more than the mocks' 32 and 37); beside the rail the neck is as wide as the main column and as high as
 * the neck's shape lets it be (the board at least 4 times as long as high, J82, and the strings 46 x S apart at the
 * most, CX-03), with the height left over blank. These are what that rule gives, rounded down.
 */
const SIZES = [
  { width: 1000, height: 510, scale: 1, share: 0.44 },
  { width: 744, height: 1000, scale: 1, share: 0.23 },
  { width: 1194, height: 690, scale: 1, share: 0.47 },
  { width: 1470, height: 830, scale: 1, share: 0.33 },
  { width: 1920, height: 1460, scale: 1.6, share: 0.3 },
  { width: 2560, height: 1440, scale: 1.73, share: 0.36 },
  { width: 3840, height: 1460, scale: 1.75, share: 0.37 },
] as const;

async function open(page: Page, width: number, height: number, density: Density = "mouse"): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript((d) => {
    document.addEventListener("DOMContentLoaded", () => document.documentElement.setAttribute("data-density", d));
  }, density);
  await openApp(page, { hash: "#/practice" });
  await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
  await expect(page.locator('[data-part="drill-name"]')).toBeVisible();
  await expect(page.locator(PARTS.tab).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The neck and the tab are drawn from the first frame; the room is measured after it.
  await page.waitForTimeout(250);
}

/**
 * The labels in the markers shrink with the strings below 30 px apart (CX-03, J78, the neck's own rule), so on a short window
 * they are 11 px at the least: the one text of the three parts that is allowed to be under 16 x S.
 */
const isMarkerLabel = (line: string): boolean => /^small text (b|#)?[1-7]: 1[1-5](\.\d)? \(least/.test(line);

const box = async (at: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await at.boundingBox();
  if (b === null) throw new Error("not drawn");
  return b;
};
const middle = (b: { y: number; height: number }): number => b.y + b.height / 2;
const transport = (page: Page): Locator => page.locator('[data-screen="practice"] [data-part="transport"]');
const rail = (page: Page): Locator => page.locator(".practice-rail");
const topBar = async (page: Page): Promise<number> => {
  const b = await box(page.locator(".shell-top"));
  return b.y + b.height;
};

/**
 * Controls of the chrome taller than the density makes them (DX-02): a control is its density's height (Go its large
 * height, a list row its row height) and its words are on one line. The instruments (the neck, the tab, the grids,
 * the chords) are not chrome, and a box for typing a note is as tall as its lines.
 */
async function oversized(page: Page, density: Density): Promise<string[]> {
  const d = DENSITY[density];
  return page.evaluate(
    ({ most, row, instruments }) => {
      const out: string[] = [];
      for (const el of document.querySelectorAll('[data-screen="practice"] [data-control], .practice-rail [data-control]')) {
        if (instruments.some((q) => el.closest(q) !== null) || !el.checkVisibility() || el.matches("textarea, [data-control=readout]")) continue;
        const kind = el.getAttribute("data-control") ?? "";
        // A choice or a toggle is drawn on the face over its hidden input.
        const face = el.matches("label") ? (el.querySelector(":scope > span, .op-toggle-face") ?? el) : el;
        const h = face.getBoundingClientRect().height;
        const least = el.matches("[data-row]") ? row : kind === "go" ? Math.max(most, 56) : most;
        if (h > least + 1.5) out.push(`${kind} "${(el.textContent ?? "").trim().slice(0, 30)}": ${String(Math.round(h))} px`);
      }
      return out;
    },
    { most: Math.max(d.control, d.large), row: d.row, instruments: [...INSTRUMENTS] },
  );
}

for (const density of DENSITIES) {
  for (const { width, height, scale, share } of SIZES) {
    const railed = width >= RAIL_AT;
    // The bar holds Speed up by itself, Count-in, Click (and, without the rail, Open in Play) in its row where it has the room (from 1000 px wide, with either density); else they are in More.
    const inline = width >= 1000;
    test.describe(`${String(width)}x${String(height)}, ${density}`, () => {
      test(`the neck, the tab and the transport are in the window${railed ? ", and so is the whole page" : ""}, with the music at 16 x S px and the chrome at its density's sizes`, async ({ page }) => {
        await open(page, width, height, density);
        expect(await scaleOf(page)).toBe(scale);
        await page.evaluate(() => window.scrollTo(0, 0));
        const parts = railed ? { ...PARTS, controls: `${PARTS.controls}, .practice-rail` } : PARTS;
        const report: FitReport = await fitOf(page, parts);
        expect(report.density).toBe(density);
        const found = misfits(report, ["neck", "tab", "controls"]).filter((m) => !isMarkerLabel(m));
        // Settings may scroll below where the rail folds away; what is played from may not. Beside the rail nothing scrolls the page.
        expect(railed ? found : found.filter((m) => !m.startsWith("the page scrolls down"))).toEqual([]);
      });

      test(`content starts right under the top bar, and ${railed ? "the rail is on the left, from the top bar to the bottom of the window" : "the rail folds away: the settings are under the neck and the tab"}`, async ({ page }) => {
        await open(page, width, height, density);
        const top = await topBar(page);
        const head = await box(page.locator(".practice-head"));
        expect(head.y - top, "no vertical centering: the head is right under the top bar").toBeLessThanOrEqual(12);
        if (!railed) {
          await expect(rail(page)).toHaveCount(0);
          const neck = await box(page.locator(PARTS.neck));
          const settings = await box(page.locator(".practice-settings"));
          expect(settings.y, "the settings are under the neck").toBeGreaterThanOrEqual(neck.y + neck.height - 1);
          return;
        }
        const r = await box(rail(page));
        expect(r.x, "at the window's left").toBeLessThanOrEqual(0.5);
        expect(Math.abs(r.width - DENSITY[density].rail), `the rail is ${String(DENSITY[density].rail)} px`).toBeLessThanOrEqual(1);
        expect(Math.abs(r.y - top), "from the top bar").toBeLessThanOrEqual(1);
        expect(Math.abs(r.y + r.height - height), "to the bottom of the window").toBeLessThanOrEqual(1);
        expect(await rail(page).evaluate((el) => getComputedStyle(el).backgroundColor), "the rail's charcoal (DX-03)").toBe("rgb(46, 43, 40)");
        // The main column is beside the rail: the head, the neck, the tab and the bar.
        for (const at of [page.locator(".practice-head"), page.locator(PARTS.neck), page.locator(PARTS.tab), transport(page)]) expect((await box(at)).x, "beside the rail").toBeGreaterThanOrEqual(r.x + r.width - 0.5);
      });

      test(`the neck takes the room: at least ${String(Math.round(share * 100))} percent of the window${railed ? ", the main column's width and the most height CX-03 allows" : ""}`, async ({ page }) => {
        test.skip(density === "touch" && !railed, "touch at the iPad sizes: the bar is taller, the neck gives way");
        await open(page, width, height, density);
        const neck = await box(page.locator(PARTS.neck));
        const got = (neck.width * neck.height) / (width * height);
        expect(got, `neck ${String(Math.round(neck.width))}x${String(Math.round(neck.height))}`).toBeGreaterThanOrEqual(density === "touch" ? share - 0.03 : share);
        if (railed) {
          const r = await box(rail(page));
          expect(neck.x - (r.x + r.width), "the neck starts at the rail").toBeLessThanOrEqual(24);
          expect(width - (neck.x + neck.width), "and goes to the window's right").toBeLessThanOrEqual(24);
        }
      });

      test(`the transport is one row at the bottom${inline ? ", with its own controls in it" : ", with More for the rest"}${railed ? "; Open in Play is in the rail" : ""}`, async ({ page }) => {
        await open(page, width, height, density);
        const bar = transport(page);
        const row = [
          bar.getByRole("button", { name: /^Start / }),
          bar.getByRole("button", { name: /^\u22125 bpm slower/ }),
          bar.getByRole("textbox", { name: "Tempo in beats per minute" }),
          bar.getByRole("button", { name: /^\+5 bpm faster/ }),
          bar.getByRole("button", { name: "Tap", exact: true }),
        ];
        const rest = inline
          ? [bar.getByRole("button", { name: /^Speed up by itself:/ }), bar.getByRole("checkbox", { name: /Count-in/ }), bar.getByRole("checkbox", { name: /^Click/ }), ...(railed ? [] : [bar.getByRole("button", { name: "Open in Play" })])]
          : [bar.getByRole("button", { name: /^More/ })];
        const middles: number[] = [];
        let last = -1;
        for (const at of [...row, ...rest]) {
          const b = await box(at);
          middles.push(middle(b));
          expect(b.x, "left to right").toBeGreaterThanOrEqual(last - 0.5);
          last = b.x + b.width;
        }
        const b = await box(bar);
        expect(Math.max(...middles) - Math.min(...middles), "one row").toBeLessThanOrEqual(4);
        // One row high: the chrome does not grow with S (DX-01).
        expect(b.height, "the bar is one row high").toBeLessThanOrEqual(DENSITY[density].large + 20);
        expect(last, "the row is inside the bar").toBeLessThanOrEqual(b.x + b.width + 0.5);
        expect(last, "the row is inside the window").toBeLessThanOrEqual(width + 0.5);
        if (railed) {
          await expect(bar.getByRole("button", { name: "Open in Play" })).toHaveCount(0);
          await expect(bar.getByRole("button", { name: /^More/ })).toHaveCount(0);
          await expect(rail(page).getByRole("button", { name: "Open in Play" })).toBeVisible();
          expect(height - (b.y + b.height), "at the bottom of the window").toBeLessThanOrEqual(12);
        } else if (inline) {
          await expect(bar.getByRole("button", { name: /^More/ })).toHaveCount(0);
        } else {
          await bar.getByRole("button", { name: /^More/ }).click();
          const sheet = page.getByRole("dialog", { name: "More" });
          await expect(sheet.getByRole("button", { name: /^Speed up by itself:/ })).toBeVisible();
          await expect(sheet.getByRole("button", { name: "Open in Play" })).toBeVisible();
          await page.keyboard.press("Escape");
        }
      });

      test("nothing is under another: the neck is above the tab, and the tab (bar numbers, six lines, digits) is above the bar", async ({ page }) => {
        await open(page, width, height, density);
        await page.evaluate(() => window.scrollTo(0, 0));
        const neck = await box(page.locator(PARTS.neck));
        const tab = await box(page.locator(PARTS.tab));
        const bar = await box(transport(page));
        const clipped = await page.evaluate((sel) => {
          const wrap = document.querySelector(sel)?.closest(".practice-preview");
          if (wrap === null || wrap === undefined) return "no wrapper";
          if (getComputedStyle(wrap).overflowY !== "visible") return "the tab's wrapper clips it";
          return wrap.getBoundingClientRect().height < (document.querySelector(sel)?.getBoundingClientRect().height ?? 0) - 0.5 ? "the tab's wrapper is lower than the tab" : "";
        }, PARTS.tab);
        expect(clipped, "the tab is whole").toBe("");
        expect(neck.y + neck.height, "the neck ends above the tab").toBeLessThanOrEqual(tab.y + 1);
        expect(tab.y + tab.height, "the tab ends above the bar").toBeLessThanOrEqual(bar.y + 1);
      });

      test("the title block is one line: the label, the title, Change, the notes and bars, today and History", async ({ page }) => {
        await open(page, width, height, density);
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
        expect(Math.max(...middles) - Math.min(...middles), "one line").toBeLessThanOrEqual(18);
        // Chrome has one size on every window (DX-01): the head is as high as a control and its readout, whatever S is.
        const head = (await box(page.locator(".practice-head"))).height;
        expect(head, "the head is one line high, or two where the title would be cut").toBeLessThanOrEqual(width < 800 ? 100 : DENSITY[density].control + 14);
        if (height >= 720) {
          const cut = await page.locator('[data-part="drill-name"]').evaluate((e) => (e.closest("h1")?.scrollWidth ?? 0) > (e.closest("h1")?.clientWidth ?? 0) + 1);
          expect(cut, "the title is not cut").toBe(false);
        }
      });

      test("the chrome takes the compact kit: every control at its density's size, none taller", async ({ page }) => {
        await open(page, width, height, density);
        const found = await audit(page);
        expect(found.small, `as large as the ${density} density asks`).toEqual([]);
        expect(await oversized(page, density), "no taller").toEqual([]);
      });

      if (!railed) {
        test("the settings keep room under them: nothing hides under the bar when the page is scrolled to its end", async ({ page }) => {
          await open(page, width, height, density);
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          const bar = await box(transport(page));
          for (const at of [page.getByText("Hammer-ons and pull-offs", { exact: true }), page.getByRole("button", { name: "Save to library" })]) {
            const b = await box(at);
            expect(b.y + b.height, "ends above the bar").toBeLessThanOrEqual(bar.y + 0.5);
          }
        });
      } else {
        test("the rail holds the picker and the settings: Labels, Pattern and Accents in one row, Rhythm a field, Direction, Picking, the techniques, Save to library, Open in Play and Back to Explore", async ({ page }) => {
          await open(page, width, height, density);
          const r = rail(page);
          await expect(r.getByRole("group", { name: "Labels" })).toBeVisible();
          const pattern = await box(r.getByLabel("Pattern", { exact: true }));
          const accents = await box(r.getByLabel("Accents", { exact: true }));
          expect(Math.abs(pattern.y - accents.y), "Pattern and Accents share a row").toBeLessThanOrEqual(1);
          expect(accents.x, "Accents beside Pattern").toBeGreaterThanOrEqual(pattern.x + pattern.width - 0.5);
          const rhythm = r.getByRole("button", { name: /^Rhythm: / });
          await expect(rhythm).toHaveAttribute("data-control", "field");
          await expect(r.getByRole("group", { name: "Rhythm" })).toHaveCount(0);
          for (const name of ["Direction", "Picking"]) await expect(r.getByRole("group", { name })).toBeVisible();
          await expect(r.getByText("Hammer-ons and pull-offs", { exact: true })).toBeVisible();
          for (const name of ["Save to library", "Open in Play", "Back to Explore"]) await expect(r.getByRole("button", { name })).toBeVisible();
          // Everything in it is in the window without scrolling the rail, for the scale drill.
          const back = await box(r.getByRole("button", { name: "Back to Explore" }));
          expect(back.y + back.height, "the rail's last control is in the window").toBeLessThanOrEqual(height + 0.5);
          // The rhythm field opens its choices, and a pick closes them.
          await rhythm.click();
          const sheet = page.getByRole("dialog", { name: "Rhythm" });
          await sheet.getByRole("radio", { name: "Triplets" }).click();
          await expect(sheet).toBeHidden();
          await expect(r.getByRole("button", { name: "Rhythm: Triplets" })).toBeVisible();
          expect(await withSession(page, (s) => s.practice.getState().exercise.choice.rhythm)).toBe("triplets");
        });
      }
    });
  }
}

test.describe("the rail follows the window's width, not S (DX-01, DX-08)", () => {
  // S is above 1 at 1240 x 1000 and the rail stays folded; S is 1 at 1280 x 700 and the rail is there.
  for (const { width, height, railed } of [
    { width: 1240, height: 1000, railed: false },
    { width: 1280, height: 700, railed: true },
  ]) {
    test(`${String(width)}x${String(height)}: ${railed ? "the rail" : "no rail"}`, async ({ page }) => {
      await open(page, width, height);
      await expect(rail(page)).toHaveCount(railed ? 1 : 0);
      const found = misfits(await fitOf(page, PARTS), ["neck", "tab", "controls"]).filter((m) => !isMarkerLabel(m));
      expect(railed ? found : found.filter((m) => !m.startsWith("the page scrolls down"))).toEqual([]);
    });
  }
});

test.describe("every kind of drill takes the compact kit and the rail", () => {
  const KINDS = [
    { name: "the keys drill", set: (p: Page) => withSession(p, (s) => s.practice.commands.changeDrill("keys")), ready: ".practice-keyname-now" },
    { name: "strumming", set: (p: Page) => withSession(p, (s) => s.practice.commands.changeDrill("strumming")), ready: '[data-part="patterns"]' },
    {
      name: "a progression",
      set: async (p: Page) => {
        await withSession(p, (s) => s.practice.commands.changeDrill("strumming"));
        await withSession(p, (s) => s.practice.commands.setStrumWhat("progression"));
      },
      ready: ".practice-chords",
    },
    { name: "the click", set: (p: Page) => withSession(p, (s) => s.practice.commands.changeDrill("click")), ready: '[data-part="click-settings"]' },
  ] as const;
  for (const density of DENSITIES) {
    for (const { width, height } of [
      { width: 1470, height: 830 },
      { width: 1000, height: 510 },
    ]) {
      const railed = width >= RAIL_AT;
      for (const kind of KINDS) {
        test(`${kind.name} at ${String(width)}x${String(height)}, ${density}: ${railed ? "its settings in the rail, " : ""}the transport in the window, every control at its density's size`, async ({ page }) => {
          await open(page, width, height, density);
          await kind.set(page);
          await expect(page.locator(kind.ready).first()).toBeVisible();
          await page.waitForTimeout(250);
          await page.evaluate(() => window.scrollTo(0, 0));
          if (railed) {
            await expect(rail(page).locator('[data-part="how-to-play"]')).toBeVisible();
            await expect(rail(page).getByRole("button", { name: "Open in Play" })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), "the page does not scroll").toBeLessThanOrEqual(1);
          }
          const bar = await box(transport(page));
          expect(bar.y + bar.height, "the transport is in the window").toBeLessThanOrEqual(height + 0.5);
          const found = await audit(page);
          expect(found.small, `as large as the ${density} density asks`).toEqual([]);
          expect(await oversized(page, density), "no taller").toEqual([]);
        });
      }
      test(`the history at ${String(width)}x${String(height)}, ${density}: right under the top bar, every control at its density's size`, async ({ page }) => {
        await open(page, width, height, density);
        await page.getByRole("button", { name: "History" }).click();
        await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
        const head = await box(page.locator(".practice-head"));
        expect(head.y - (await topBar(page)), "right under the top bar").toBeLessThanOrEqual(12);
        const found = await audit(page);
        expect(found.small).toEqual([]);
        expect(await oversized(page, density)).toEqual([]);
      });
    }
  }

  test("on touch, a rail taller than the window scrolls by itself and the page stays put (DX-10)", async ({ page }) => {
    await open(page, 1470, 830, "touch");
    await withSession(page, (s) => s.practice.commands.changeDrill("click"));
    await withSession(page, (s) => s.practice.commands.setSilentBars({ play: 3, mute: 1 }));
    await expect(page.locator('[data-part="click-settings"]')).toBeVisible();
    const r = rail(page);
    expect(await r.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), "the page does not scroll").toBeLessThanOrEqual(1);
    const bar = await box(transport(page));
    expect(bar.y + bar.height).toBeLessThanOrEqual(830.5);
  });
});

test.describe("the pattern list", () => {
  for (const density of DENSITIES) {
    for (const { width, height } of [
      { width: 1470, height: 830 },
      { width: 1000, height: 510 },
    ]) {
      test(`at ${String(width)}x${String(height)}, ${density}: each pattern is one row, its level never wraps under its name`, async ({ page }) => {
        await open(page, width, height, density);
        await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
        await expect(page.locator('[data-part="patterns"]')).toBeVisible();
        const rows = await page.locator(".practice-pattern").evaluateAll((els) =>
          els.map((el) => {
            const name = el.querySelector(".practice-pattern-name")?.getBoundingClientRect();
            return { height: el.getBoundingClientRect().height, name: name === undefined ? 0 : name.height, text: el.textContent ?? "" };
          }),
        );
        expect(rows.length).toBeGreaterThan(10);
        for (const r of rows) {
          expect(r.height, `${r.text}: one row`).toBeLessThanOrEqual(DENSITY[density].row + 1);
          expect(r.name, `${r.text}: the name is one line`).toBeLessThanOrEqual(DENSITY[density].text * 1.5);
        }
        // Each level is said once, over its patterns, and not on each row.
        expect(await page.locator('[data-part="patterns"]').getByText(/^Level \d+$/).count()).toBeGreaterThanOrEqual(5);
      });
    }
  }
});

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
    { width: 1000, height: 510 },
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
      expect(width >= RAIL_AT ? found.filter((m) => !isMarkerLabel(m)) : found.filter((m) => !m.startsWith("the page scrolls down") && !isMarkerLabel(m))).toEqual([]);
    });
  }
});

test("the picture at 1000x510: the neck, the whole tab and the one-row bar, no scroll", async ({ page }) => {
  await open(page, 1000, 510);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot("practice-1000x510.png", { animations: "disabled" });
});

test("the picture at 1470x830: the rail, the neck, the tab and the one-row bar", async ({ page }) => {
  await open(page, 1470, 830);
  await expect(page).toHaveScreenshot("practice-1470x830.png", { animations: "disabled" });
});

test("the techniques drill (hammer-ons and pull-offs on) at 1000x510: the neck, the whole tab and the bar are in the window and none is under another", async ({ page }) => {
  await open(page, 1000, 510);
  await withSession(page, (s) => s.practice.commands.setExercise({ legato: true }));
  await expect(page.locator(".op-ribbon text", { hasText: /^H$/ }).first()).toBeVisible();
  await page.waitForTimeout(250);
  await page.evaluate(() => window.scrollTo(0, 0));
  const found = misfits(await fitOf(page, PARTS), ["neck", "tab", "controls"]).filter((m) => !m.startsWith("the page scrolls down") && !isMarkerLabel(m));
  expect(found).toEqual([]);
  const neck = await box(page.locator(PARTS.neck));
  const tab = await box(page.locator(PARTS.tab));
  const bar = await box(transport(page));
  expect(neck.y + neck.height, "the neck ends above the tab").toBeLessThanOrEqual(tab.y + 1);
  expect(tab.y + tab.height, "the tab ends above the bar").toBeLessThanOrEqual(bar.y + 1);
  await expect(page).toHaveScreenshot("practice-1000x510-techniques.png", { animations: "disabled" });
});
