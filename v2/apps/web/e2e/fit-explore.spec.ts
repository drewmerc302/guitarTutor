import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, WINDOWS, type FitReport } from "./support/fit";
import { together, type Check } from "./support/together";

/**
 * Explore and the fit rule of 04 section 3.1, with the dense layout of section 3.2: at every size from 1000 x 510 up,
 * with a mouse and on touch, the neck and the controls (the rail, the toolbar over the neck, the info row under it) end
 * inside the window with no page scroll, the music's labels no smaller than 16 x S and the chrome's text at the fixed
 * sizes of its density (DX-01, DX-02). The rail is on the left, one toolbar row over the neck and one info row under it
 * (DX-05); the neck has one box in every mode (DX-06); a rail too tall for the window scrolls by itself (DX-10).
 */
test.use({ deviceScaleFactor: 1 });

type Density = "mouse" | "touch";
const DENSITIES: readonly Density[] = ["mouse", "touch"];

/** Every control of the screen: the rail, the toolbar over the neck and the info row under it. */
const CONTROLS = ".explore-rail, .explore-toolbar, .explore-info";

/** The neck as the window sees it: the box that scrolls across where the drawing is longer than the room, and not the drawing inside it. */
const NECK = ".explore-neck";

type Mode = "scale" | "chord" | "arpeggio" | "triads" | "intervals" | "chart";
const NECK_MODES: readonly Exclude<Mode, "chart">[] = ["scale", "chord", "arpeggio", "triads", "intervals"];

async function open(page: Page, width: number, height: number, density: Density = "mouse"): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash: "#/practice" });
  // The root's `data-density` wins over the pointer (DX-02).
  await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(250);
}

async function show(page: Page, mode: Mode): Promise<void> {
  await withSession(
    page,
    async (s, m) => {
      const { commands } = s.explore;
      if (m === "chart") {
        await commands.setLens({ type: "chord", quality: "maj" });
        commands.setChordView("chart");
        return;
      }
      commands.setChordView("neck");
      if (m === "scale") await commands.setLens({ type: "scale", scale: "minor-pentatonic" });
      else if (m === "intervals") await commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] });
      else await commands.setLens({ type: m, quality: "maj" });
    },
    mode,
  );
  await page.waitForTimeout(250);
}

/** The box of the neck's drawing, rounded to the pixel. */
async function neckBox(page: Page): Promise<string> {
  return page.locator(".explore-neck svg[data-neck]").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height].map((n) => Math.round(n)).join(",");
  });
}

const where = (report: FitReport): string => `neck bottom ${String(Math.round(report.parts.neck?.bottom ?? 0))}, controls bottom ${String(Math.round(report.parts.controls?.bottom ?? 0))}`;

for (const { width, height, density } of WINDOWS) {
  test(`${String(width)}x${String(height)} ${density}: the neck fits the window`, async ({ page }) => {
    await open(page, width, height, density);
    await together([
      // Before the modes: it looks at the scale the screen opens with. On touch the quieter actions are in More (their own test, below).
      ...(density === "mouse"
        ? [
            ["DX-05: Show in four rows and the Key in two rows of six in the rail; the toolbar right under the top bar, over the neck; the info row under it", async () => {
              const rail = page.locator(".explore-rail");
              const show = await rail.locator(".explore-show").getByRole("radio").evaluateAll((els) => els.map((el) => ({ name: el.closest("label")?.textContent?.trim() ?? "", top: Math.round((el.closest("label") ?? el).getBoundingClientRect().top) })));
              expect(show.map((r) => r.name)).toEqual(["Scale", "Chord", "Arpeggio", "Triads", "Intervals", "Progression", "Strumming", "Click", "All 12 keys"]);
              expect(new Set(show.map((r) => r.top)).size, "Show in four rows").toBe(4);
              const keys = await rail.locator(".explore-roots").getByRole("radio").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
              expect(keys).toHaveLength(12);
              const rows = [...new Set(keys)];
              expect(rows, "two rows").toHaveLength(2);
              expect(keys.filter((t) => t === rows[0]), "six in the first").toHaveLength(6);
              // The scale is a list of rows with "All 41 scales" at its end.
              await expect(rail.locator(".explore-types[data-types] > .op-list > .op-row")).toHaveCount(5);
              await expect(rail.locator(".explore-all").getByText(/^All \d+ scales/)).toBeVisible();
              // Labels: one row.
              const labels = await rail.getByRole("group", { name: "Labels" }).getByRole("radio").evaluateAll((els) => els.map((el) => Math.round((el.closest("label") ?? el).getBoundingClientRect().top)));
              expect(new Set(labels).size, "Labels in one row").toBe(1);

              const bar = await page.evaluate(() => document.querySelector(".shell-top")?.getBoundingClientRect().bottom ?? 0);
              const toolbar = await page.locator(".explore-toolbar").boundingBox();
              const neck = await page.locator(".explore-neck").boundingBox();
              const info = await page.locator(".explore-info").boundingBox();
              const railBox = await rail.boundingBox();
              if (width >= 1000) {
                // Beside the main column: the rail on the left, the toolbar right under the top bar (no vertical centering).
                expect(railBox?.x ?? 1, "the rail at the left edge").toBeLessThanOrEqual(0.5);
                expect(neck?.x ?? 0, "the neck right of the rail").toBeGreaterThanOrEqual((railBox?.x ?? 0) + (railBox?.width ?? 0) - 0.5);
                expect((toolbar?.y ?? 0) - bar, "right under the top bar").toBeLessThanOrEqual(12);
              }
              expect((toolbar?.y ?? 0) + (toolbar?.height ?? 0), "the toolbar over the neck").toBeLessThanOrEqual((neck?.y ?? 0) + 0.5);
              expect(info?.y ?? 0, "the info row under the neck").toBeGreaterThanOrEqual((neck?.y ?? 0) + (neck?.height ?? 0) - 0.5);
              const toolbarParts = page.locator(".explore-toolbar");
              for (const name of ["Save this view", "Copy link", "Add overlay", "Previous position", "Next position"]) await expect(toolbarParts.getByRole("button", { name, exact: true }), name).toBeVisible();
              await expect(toolbarParts.getByRole("group", { name: "Positions" }).or(toolbarParts.getByLabel("Positions", { exact: true })).first()).toBeVisible();
              const info2 = page.locator(".explore-info");
              await expect(info2.getByLabel("What the markers mean")).toBeVisible();
              await expect(info2.getByRole("group", { name: "Degrees shown" })).toBeVisible();
            }],
          ] satisfies Check[]
        : []),

      ["every mode fits: the neck and every control inside the window, no page scroll, no text under its size; the neck has one box in all that have a tab (DX-06)", async () => {
        const boxes = new Map<string, string>();
        for (const mode of NECK_MODES) {
          await show(page, mode);
          const report = await fitOf(page, { neck: NECK, tab: undefined, controls: CONTROLS });
          expect(report.density).toBe(density);
          // Low or upright, the page scrolls down to the tab; the neck and its controls are in the window all the same.
          const low = height < 600 || width < 1000;
          expect(misfits(report, ["neck", "controls"]).filter((m) => !low || m !== "the page scrolls down"), `${mode}: ${where(report)}`).toEqual([]);
          // Intervals have no drill and so no tab: their neck takes that room.
          if (mode !== "intervals") boxes.set(mode, await neckBox(page));
          // DX-06: the whole neck where a fret can be 44 px wide.
          if (width < 1470) continue;
          const frets = await withSession(page, (x) => x.explore.getState().neck.frets);
          expect([frets.loFret, frets.hiFret], mode).toEqual([0, 24]);
          await expect(page.getByRole("group", { name: "Frets", exact: true })).toHaveCount(0);
          const across = await page.locator(".explore-neck svg[data-neck]").evaluate((el) => el.getBoundingClientRect().width);
          expect(across / 24.8, "every fret at least 44 px on average").toBeGreaterThanOrEqual(44);
          expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth), "no scrolling sideways").toBeLessThanOrEqual(0);
        }
        expect(new Set(boxes.values()).size, JSON.stringify(Object.fromEntries(boxes))).toBe(1);
      }],

      ["the chart of chord shapes: the controls fit; the chart itself is a poster that scrolls", async () => {
        await show(page, "chart");
        const report = await fitOf(page, { neck: undefined, tab: undefined, controls: ".explore-rail, .explore-toolbar" });
        expect(misfits(report, ["controls"]).filter((m) => m !== "the page scrolls down")).toEqual([]);
      }],
    ]);
  });
}

test.describe("DX-06: the same neck box in every mode with a tab, by window", () => {
  for (const { width, height } of [{ width: 1470, height: 830 }] as const) {
    for (const density of ["mouse"] as const) {
      test(`${String(width)}x${String(height)} ${density}: switching Scale, Chord, Arpeggio and Triads with the Show choice leaves the neck where it is, to the pixel`, async ({ page }) => {
        await open(page, width, height, density);
        const first = await neckBox(page);
        for (const name of ["Chord", "Arpeggio", "Triads", "Scale"]) {
          await page.locator(".explore-show").getByRole("radio", { name, exact: true }).check();
          await page.waitForTimeout(150);
          expect(await neckBox(page), name).toBe(first);
        }
      });
    }
  }
});

test.describe("DX-06: the whole neck where a fret can be 44 px wide, else 12 frets and a pager", () => {
  for (const { width, height } of [{ width: 1194, height: 690 }] as const) {
    test(`${String(width)}x${String(height)}: frets 0 to 12 with the pager "Frets 0 to 12 | 12 to 24" in place of Lower and Higher frets; the box stays`, async ({ page }) => {
      await open(page, width, height);
      await expect(page.getByRole("button", { name: /^(Lower|Higher) frets$/ })).toHaveCount(0);
      const pager = page.getByRole("group", { name: "Frets", exact: true });
      await expect(pager.getByRole("radio", { name: "0 to 12" })).toBeChecked();
      const before = await neckBox(page);
      expect(await withSession(page, (x) => x.explore.getState().neck.frets)).toMatchObject({ loFret: 0, hiFret: 12 });
      await pager.getByRole("radio", { name: "12 to 24" }).check();
      await expect.poll(() => withSession(page, (x) => x.explore.getState().neck.frets)).toMatchObject({ loFret: 12, hiFret: 24 });
      expect(await neckBox(page), "the same box for the other half").toBe(before);
      // A lens that frames other frets is shown on its page: every mode keeps a page of 12.
      for (const mode of NECK_MODES) {
        await show(page, mode);
        const frets = await withSession(page, (x) => x.explore.getState().neck.frets);
        expect(frets.hiFret - frets.loFret, mode).toBe(12);
        expect([0, 12], mode).toContain(frets.loFret);
      }
    });
  }
});

test.describe("DX-05: the rail on the left, one toolbar row over the neck, one info row under it", () => {
  test("the toolbar and the info row take one row from about 1250 px of main column, two under it", async ({ page }) => {
    for (const [width, height, rows] of [
      [1194, 690, 2],
      [1470, 830, 2],
      [2560, 1440, 1],
      [1920, 1460, 1],
    ] as const) {
      await open(page, width, height);
      // A row is as high as a control; the rows are a gap apart.
      const { h, info, control, gap } = await page.evaluate(() => {
        const bar = document.querySelector(".explore-toolbar") as HTMLElement;
        return {
          h: bar.getBoundingClientRect().height,
          info: (document.querySelector(".explore-info") as HTMLElement).getBoundingClientRect().height,
          control: (document.querySelector(".explore-toolbar button") as HTMLElement).getBoundingClientRect().height,
          gap: parseFloat(getComputedStyle(bar).rowGap),
        };
      });
      expect(Math.round(h), `${String(width)}x${String(height)}: the toolbar`).toBe(Math.round(rows * control + (rows - 1) * gap));
      // The info row has at least its rows, and takes the height the neck leaves (tc gate finding 1).
      expect(Math.round(info), `${String(width)}x${String(height)}: the info row`).toBeGreaterThanOrEqual(Math.round(rows * control + (rows - 1) * gap));
    }
  });

  test("on touch under 1250 px of main column the quieter actions fold into More", async ({ page }) => {
    await open(page, 1194, 690, "touch");
    const toolbar = page.locator(".explore-toolbar");
    for (const name of ["Save this view", "Copy link", "Add overlay"]) await expect(toolbar.getByRole("button", { name, exact: true }), name).toHaveCount(0);
    await toolbar.getByRole("button", { name: /^More/ }).click();
    const more = page.getByRole("dialog", { name: "More" });
    for (const name of ["Save this view", "Copy link", "Add overlay"]) await expect(more.getByRole("button", { name, exact: true }), name).toBeVisible();
    // The overlay opens its own sheet from More.
    await more.getByRole("button", { name: "Add overlay" }).click();
    await expect(page.getByRole("dialog", { name: "Overlay" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
    // From 1250 px of main column on touch, all of them are in the toolbar.
    await open(page, 1920, 1460, "touch");
    for (const name of ["Save this view", "Copy link", "Add overlay"]) await expect(page.locator(".explore-toolbar").getByRole("button", { name, exact: true }), name).toBeVisible();
    await expect(page.locator(".explore-toolbar").getByRole("button", { name: /^More/ })).toHaveCount(0);
  });

  test("every control that exists stays reachable", async ({ page }) => {
    await open(page, 1194, 690);
    const rail = page.locator(".explore-rail");
    await expect(page.locator(".explore-toolbar").getByRole("button", { name: "Add overlay" })).toBeAttached();
    await expect(rail.getByRole("group", { name: "Labels" })).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Chord", exact: true }).check();
    await expect(rail.getByText("Build a chord")).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true }).check();
    await expect(rail.getByText("Compare inversions")).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Intervals", exact: true }).check();
    await expect(rail.getByRole("textbox", { name: /Type the intervals/ })).toBeAttached();
  });
});

/** Large text, the info row and where the focus goes: the findings of the a11y and task-conformance gates on D2. */
test.describe("the gates' findings: large text, the info row, focus", () => {
  // a11y finding 1: the rows are chosen by the column's width in the reader's text, and the toolbar grows to hold them.
  for (const [width, height] of [
    [1470, 830],
    [1920, 1460],
  ] as const) {
    test(`${String(width)}x${String(height)} at 200% text: nothing in the toolbar lies over the neck, and the title wraps`, async ({ page }) => {
      await open(page, width, height);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForTimeout(300);
      const found = await page.evaluate(() => {
        const neck = (document.querySelector(".explore-neck") as HTMLElement).getBoundingClientRect();
        const bar = document.querySelector(".explore-toolbar") as HTMLElement;
        const over = [...bar.querySelectorAll("*")]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.height > 0 && r.width > 0 && r.bottom > neck.top + 0.5)
          .map(({ el, r }) => `${el.tagName}.${String(el.className)} ${String(Math.round(r.bottom))} > ${String(Math.round(neck.top))}`);
        const title = document.querySelector(".explore-title") as HTMLElement;
        const main = document.querySelector(".explore-main") as HTMLElement;
        return { over, rows: main.getAttribute("data-top-rows"), titleCut: title.scrollWidth > title.clientWidth + 1 };
      });
      expect(found.rows, "two rows at 200% text").toBe("2");
      expect(found.over, "nothing of the toolbar over the neck").toEqual([]);
      expect(found.titleCut, "the title wraps and is not cut").toBe(false);
    });
  }

  // tc finding 1: the info row takes the height the neck leaves, and on a short window the chords it fits come before the mood.
  for (const density of DENSITIES) {
    test(`1000x510 ${density}, scale: "Chords it fits" is seen whole without scrolling`, async ({ page }) => {
      await open(page, 1000, 510, density);
      await show(page, "scale");
      const found = await page.evaluate(() => {
        const info = document.querySelector(".explore-info") as HTMLElement;
        const terms = [...info.querySelectorAll("dt")].map((t) => t.textContent?.trim() ?? "");
        const at = terms.indexOf("Chords it fits");
        const dd = info.querySelectorAll("dd")[at] as HTMLElement | undefined;
        const box = info.getBoundingClientRect();
        const r = dd?.getBoundingClientRect();
        return { terms, scrolled: info.scrollTop, inside: r !== undefined && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 && r.bottom <= window.innerHeight + 0.5 };
      });
      // The chord links before the mood and the parent scale.
      const at = (term: string): number => (found.terms.includes(term) ? found.terms.indexOf(term) : Infinity);
      expect(at("Chords it fits")).toBeLessThan(Math.min(at("Mood"), at("Parent scale")));
      expect(found.scrolled).toBe(0);
      expect(found.inside, "the chord links whole in the info row").toBe(true);
    });
  }

  // a11y finding 3: an info row with more in it than it shows is a named region a keyboard reaches; one that shows all of it is not.
  test("an info row that scrolls is a region named for the lens, reached by Tab; one that does not is not", async ({ page }) => {
    await open(page, 1470, 830);
    const info = page.locator(".explore-info");
    await expect(info).not.toHaveAttribute("role", "region");
    // A short window on touch: the key and the chord links, the formula and the notes, and the mood under them.
    await open(page, 1000, 510, "touch");
    await page.waitForTimeout(300);
    expect(await info.evaluate((el) => el.scrollHeight > el.clientHeight + 1), "more in it than it shows").toBe(true);
    await expect(info).toHaveAttribute("role", "region");
    await expect(info).toHaveAttribute("tabindex", "0");
    await expect(info).toHaveAccessibleName("Scale facts");
    // A control scrolled to inside it stands a gap clear of its edges, not the 5rem kept clear of a phone's bar of places.
    const margins = await info.locator("button").first().evaluate((el) => [parseFloat(getComputedStyle(el).scrollMarginTop), parseFloat(getComputedStyle(el).scrollMarginBottom)]);
    for (const margin of margins) {
      expect(margin).toBeGreaterThan(0);
      expect(margin).toBeLessThanOrEqual(16);
    }
  });

  // a11y finding 5: a control that goes away with the focus on it hands the focus on, not to the page.
  test("the focus goes to More when the actions fold into it, and to the lens's heading when the pager goes", async ({ page }) => {
    await open(page, 2560, 1440, "touch");
    await page.locator(".explore-toolbar").getByRole("button", { name: "Save this view" }).focus();
    await page.setViewportSize({ width: 1194, height: 690 });
    const more = page.locator(".explore-toolbar").getByRole("button", { name: "More actions", exact: true });
    await expect(more).toBeVisible();
    await expect(more).toBeFocused();
    await open(page, 1180, 820);
    await page.getByRole("group", { name: "Frets", exact: true }).getByRole("radio", { name: "0 to 12" }).focus();
    await page.setViewportSize({ width: 2560, height: 1440 });
    await expect(page.getByRole("group", { name: "Frets", exact: true })).toHaveCount(0);
    await expect(page.locator("#explore-lens-title")).toBeFocused();
  });

  // a11y findings 8 and 10: the facts keep the list of terms, and the info row's lists their roles.
  test("the facts are a description list as drawn, and the key to the markers a list", async ({ page }) => {
    await open(page, 1470, 830);
    const shown = await page.locator(".explore-info dl").evaluateAll((ds) => ds.map((d) => getComputedStyle(d).display));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).not.toContain("contents");
    await expect(page.getByRole("list", { name: "What the markers mean" })).toBeVisible();
  });
});

test.describe("DX-10: a rail taller than the window scrolls by itself, and the neck stays put", () => {
  for (const density of DENSITIES) {
    test(`1000x510 ${density}, triads: the rail scrolls inside itself; the page does not move`, async ({ page }) => {
      await open(page, 1000, 510, density);
      await show(page, "triads");
      const rail = page.locator(".explore-rail");
      const inner = await rail.evaluate((el) => ({ overflowY: getComputedStyle(el).overflowY, more: el.scrollHeight - el.clientHeight }));
      expect(inner.overflowY).toBe("auto");
      expect(inner.more, "more in the rail than the window holds").toBeGreaterThan(0);
      const before = await neckBox(page);
      await rail.getByText("Compare inversions").scrollIntoViewIfNeeded();
      await expect(rail.getByText("Compare inversions")).toBeInViewport();
      expect(await rail.evaluate((el) => el.scrollTop), "the rail scrolled").toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY), "the page did not").toBe(0);
      expect(await neckBox(page), "the neck stayed put").toBe(before);
    });
  }
});

test("844x390 (a sideways phone, best effort): reported, not required", async ({ page }) => {
  await open(page, 844, 390);
  const report = await fitOf(page, { neck: NECK, tab: undefined, controls: CONTROLS });
  const found = misfits(report, ["neck", "controls"]);
  test.info().annotations.push({ type: "844x390", description: found.length === 0 ? "pass" : `fail: ${found.join("; ")}` });
  expect(report.scrollsAcross, "no scrolling sideways").toBe(false);
});
