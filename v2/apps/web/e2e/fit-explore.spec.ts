import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, type FitReport } from "./support/fit";

/**
 * Explore and the fit rule of 04 section 3.1 (CX-01a, CX-02, CX-09): at every size from 1000 x 510 up, what you play
 * from, the neck and the panel's first screen of choices and the result's actions, ends inside the window with no text
 * in it smaller than 16 x S. The panel scrolls with the page, never inside itself; the page may scroll for what is
 * below (the position, the lens in words, the rest of the choices).
 */
test.use({ deviceScaleFactor: 1 });

const SIZES = [
  { width: 1000, height: 510 },
  { width: 744, height: 1000 },
  { width: 1194, height: 690 },
  { width: 1440, height: 900 },
  { width: 1470, height: 830 },
  { width: 1920, height: 1460 },
  { width: 2560, height: 1440 },
  { width: 3840, height: 1460 },
] as const;

/** The first screen of choices (Show across the top, the key in the panel) and the actions of the result, one part. */
const CONTROLS = ".explore-show, .explore-roots, .explore-under, .explore-actions";

/** The neck as the window sees it: the box that scrolls across where the drawing is longer than the room, and not the drawing inside it. */
const NECK = ".explore-neck";

type Mode = "scale" | "chord" | "arpeggio" | "triads" | "intervals" | "chart";
const MODES: readonly Mode[] = ["scale", "chord", "arpeggio", "triads", "intervals", "chart"];

async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash: "#/explore" });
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

/** What fails the rule: the neck (where there is one) and the controls inside the window, no small text. The page may scroll down. */
function problems(report: FitReport, mode: Mode): string[] {
  const parts = misfits(report, mode === "chart" ? ["controls"] : ["neck", "controls"]);
  return parts.filter((m) => m !== "the page scrolls down");
}

for (const { width, height } of SIZES) {
  test.describe(`${String(width)}x${String(height)}`, () => {
    for (const mode of MODES) {
      test(`${mode}: the neck, the first choices and the result's actions end inside the window, and no text is smaller than 16 x S`, async ({ page }) => {
        await open(page, width, height);
        await show(page, mode);
        const report = await fitOf(page, { neck: NECK, tab: undefined, controls: CONTROLS });
        const found = problems(report, mode);
        if (mode === "chart") {
          // The chart is a poster: it scrolls. The actions are what is judged.
          expect(found.filter((m) => !m.startsWith("neck")), `${String(width)}x${String(height)} ${mode}`).toEqual([]);
        } else expect(found, `${String(width)}x${String(height)} ${mode}: neck bottom ${String(Math.round(report.parts.neck?.bottom ?? 0))}, controls bottom ${String(Math.round(report.parts.controls?.bottom ?? 0))}`).toEqual([]);
        expect(report.scrollsAcross, "no scrolling sideways").toBe(false);
      });
    }

    test("the panel scrolls with the page, never inside itself", async ({ page }) => {
      await open(page, width, height);
      for (const mode of MODES) {
        await show(page, mode);
        const inner = await page.locator(".explore-rail").evaluate((el) => {
          const style = getComputedStyle(el);
          return { overflowY: style.overflowY, maxHeight: style.maxHeight, scrolls: el.scrollHeight - el.clientHeight };
        });
        expect(["visible", "clip"], `${mode}: no inner scroll box`).toContain(inner.overflowY);
        expect(inner.maxHeight, `${mode}: no cap on its height`).toBe("none");
        expect(inner.scrolls, `${mode}: nothing hidden inside it`).toBeLessThanOrEqual(0);
      }
    });
  });
}

test.describe("CX-01a: Show across the top, Key in two rows of six", () => {
  for (const { width, height } of SIZES) {
    test(`${String(width)}x${String(height)}: Show is one row of five over the panel and the neck; the Key is two rows of six`, async ({ page }) => {
      await open(page, width, height);
      const row = await page.locator(".explore-show").getByRole("radio").evaluateAll((els) => els.map((el) => {
        const b = (el.closest("label") ?? el).getBoundingClientRect();
        return { name: el.closest("label")?.textContent?.trim() ?? "", top: Math.round(b.top), bottom: b.bottom };
      }));
      expect(row.map((r) => r.name)).toEqual(["Scale", "Chord", "Arpeggio", "Triads", "Intervals"]);
      expect(new Set(row.map((r) => r.top)).size, "one row").toBe(1);
      const panel = await page.locator(".explore-rail").boundingBox();
      expect(row[0]?.bottom ?? 0, "across the top, over the panel").toBeLessThanOrEqual((panel?.y ?? 0) + 1);
      const keys = await page.locator(".explore-roots").getByRole("button").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
      expect(keys).toHaveLength(12);
      const rows = [...new Set(keys)];
      expect(rows, "two rows").toHaveLength(2);
      expect(keys.filter((t) => t === rows[0]), "six in the first").toHaveLength(6);
      // Show is not in the panel as well.
      expect(await page.locator(".explore-rail").getByRole("radio", { name: "Scale", exact: true }).count(), "not repeated in the panel").toBe(0);
    });
  }

  test("under 420 px tall Show goes back to a list in the panel; every lens can still be chosen", async ({ page }) => {
    await open(page, 844, 390);
    // The same group as across the top, moved by the grid: over the panel, in a column.
    const list = page.locator(".explore-show").getByRole("radio");
    await expect(list.first()).toBeVisible();
    const show = await page.locator(".explore-show").boundingBox();
    const panel = await page.locator(".explore-rail").boundingBox();
    expect(show?.x ?? 0, "in the panel's column").toBeLessThan((panel?.x ?? 0) + 4);
    expect(show?.y ?? 0, "at the head of the panel").toBeLessThan(panel?.y ?? 0);
    expect(await list.count()).toBeGreaterThanOrEqual(5);
    const tops = await list.evaluateAll((els) => els.slice(0, 5).map((el) => Math.round((el.closest("label") ?? el).getBoundingClientRect().top)));
    expect(new Set(tops).size, "a list: one under another").toBe(5);
    await page.locator(".explore-show").getByRole("radio", { name: "Intervals", exact: true }).check();
    expect(await withSession(page, (x) => x.explore.getState().type)).toBe("intervals");
  });

  test("the focus stays on the checked Show radio when the window crosses 420 px tall", async ({ page }) => {
    await open(page, 844, 500);
    await page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true }).check();
    await page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true }).focus();
    for (const height of [390, 500, 390]) {
      await page.setViewportSize({ width: 844, height });
      await expect(page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true })).toBeFocused();
      await expect(page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true })).toBeChecked();
    }
  });
});

test.describe("CX-02: the result's title and actions", () => {
  for (const { width, height } of [
    { width: 1000, height: 510 },
    { width: 744, height: 1000 },
    { width: 1194, height: 690 },
  ] as const) {
    for (const mode of MODES) {
      test(`${String(width)}x${String(height)} ${mode}: on the first screen, directly under the neck (the chart: in its place)`, async ({ page }) => {
        await open(page, width, height);
        await show(page, mode);
        const title = await page.locator(".explore-result").getByRole("heading", { level: 2 }).boundingBox();
        const actions = await page.locator(".explore-actions").boundingBox();
        expect(title).not.toBeNull();
        expect((actions?.y ?? 0) + (actions?.height ?? 0), "the actions end inside the window").toBeLessThanOrEqual(height + 0.5);
        for (const name of ["Hear it", "Practice this", "Save this view", "Copy link"]) {
          if (name === "Practice this" && mode === "intervals") continue;
          const box = await page.locator(".explore-actions").getByRole("button", { name }).boundingBox();
          expect((box?.y ?? 0) + (box?.height ?? 0), `${name} is on the first screen`).toBeLessThanOrEqual(height + 0.5);
        }
        if (mode !== "chart") {
          const under = await page.locator(".explore-under").boundingBox();
          // Directly under the neck and its key: nothing but the key's own row between.
          expect((title?.y ?? 0) - ((under?.y ?? 0) + (under?.height ?? 0)), "the title follows the neck").toBeLessThanOrEqual(40);
          expect(title?.y ?? 0, "under it, not beside it").toBeGreaterThanOrEqual((under?.y ?? 0) + (under?.height ?? 0) - 1);
        }
      });
    }
  }

  for (const { width, height } of [
    { width: 1470, height: 830 },
    { width: 2560, height: 1440 },
    { width: 3840, height: 1460 },
  ] as const) {
    test(`${String(width)}x${String(height)}: the result is a column beside the neck, level with it`, async ({ page }) => {
      await open(page, width, height);
      const neck = await page.locator(".explore-neck-area").boundingBox();
      const title = await page.locator(".explore-result").getByRole("heading", { level: 2 }).boundingBox();
      const actions = await page.locator(".explore-actions").boundingBox();
      expect(title?.x ?? 0, "right of the neck").toBeGreaterThanOrEqual((neck?.x ?? 0) + (neck?.width ?? 0) - 1);
      expect(actions?.x ?? 0, "its actions too").toBeGreaterThanOrEqual((neck?.x ?? 0) + (neck?.width ?? 0) - 1);
      expect(Math.abs((title?.y ?? 0) - (neck?.y ?? 0)), "at the height of the neck").toBeLessThanOrEqual(24);
    });
  }

  // J78: the half ultrawide has less than 1400 px of room after the scale, so the result is under a neck that has the whole width.
  for (const { width, height } of [
    { width: 1889, height: 1449 },
    { width: 1920, height: 1460 },
  ] as const) {
    test(`${String(width)}x${String(height)}: the result is under the neck, which has the width of the window`, async ({ page }) => {
      await open(page, width, height);
      const neck = await page.locator(".explore-neck").boundingBox();
      const under = await page.locator(".explore-under").boundingBox();
      const title = await page.locator(".explore-result").getByRole("heading", { level: 2 }).boundingBox();
      expect(title?.y ?? 0, "under the neck").toBeGreaterThanOrEqual((under?.y ?? 0) + (under?.height ?? 0) - 1);
      expect(neck?.width ?? 0, "the neck takes what the panel leaves").toBeGreaterThanOrEqual(0.6 * width);
    });
  }

  test("every control that exists stays reachable", async ({ page }) => {
    await open(page, 1194, 690);
    const rail = page.locator(".explore-rail");
    await expect(rail.getByRole("button", { name: "Add overlay" })).toBeAttached();
    await expect(rail.getByRole("group", { name: "Labels" })).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Chord", exact: true }).check();
    await expect(rail.getByRole("button", { name: /Build a chord/ }).or(rail.getByText("Build a chord"))).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Triads", exact: true }).check();
    await expect(rail.getByText("Compare inversions")).toBeAttached();
    await page.locator(".explore-show").getByRole("radio", { name: "Intervals", exact: true }).check();
    await expect(rail.getByRole("textbox", { name: /Type the intervals/ })).toBeAttached();
  });
});

test.describe("CX-09: leftover width shows more frets", () => {
  for (const { width, height, least } of [
    { width: 1470, height: 830, least: 8 },
    { width: 1920, height: 1080, least: 8 },
    { width: 1889, height: 1449, least: 12 },
    { width: 2560, height: 1440, least: 8 },
    { width: 3840, height: 1460, least: 12 },
  ] as const) {
    test(`${String(width)}x${String(height)}: at least ${String(least)} frets, the whole neck in the window without scrolling sideways`, async ({ page }) => {
      await open(page, width, height);
      const frets = await withSession(page, (x) => x.explore.getState().neck.frets);
      expect(frets.hiFret - frets.loFret, "frets in view").toBeGreaterThanOrEqual(least);
      expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth), "no scrolling sideways").toBeLessThanOrEqual(0);
    });
  }
});

test.describe("CX-09: leftover height is split evenly above and below", () => {
  for (const { width, height } of [
    { width: 1470, height: 830 },
    { width: 1920, height: 1460 },
    { width: 2560, height: 1440 },
    { width: 3840, height: 1460 },
  ] as const) {
    test(`${String(width)}x${String(height)}: as much paper above the screen as under it`, async ({ page }) => {
      await open(page, width, height);
      const gaps = await page.evaluate(() => {
        const bar = document.querySelector(".shell-top")?.getBoundingClientRect().bottom ?? 0;
        const all = document.querySelector(".explore")?.getBoundingClientRect();
        return { above: (all?.top ?? 0) - bar, below: window.innerHeight - (all?.bottom ?? 0), scrolls: document.documentElement.scrollHeight - window.innerHeight };
      });
      expect(gaps.scrolls, "nothing to scroll").toBeLessThanOrEqual(0);
      // The page keeps a margin under it that the bar's side does not: the two are level to within that margin.
      expect(Math.abs(gaps.above - gaps.below), JSON.stringify(gaps)).toBeLessThanOrEqual(40);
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
