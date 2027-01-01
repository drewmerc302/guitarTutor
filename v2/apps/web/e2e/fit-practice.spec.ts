import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { audit, INSTRUMENTS } from "./support/controls";
import { fitOf, misfits, WINDOWS } from "./support/fit";
import { rgb } from "./support/look";
import { together, type Check } from "./support/together";

/**
 * The fit rule on Practice (04 section 3.1) in the dense layout (section 3.2, DX-01, DX-02): one page, with the rail on
 * the left at every size, the neck and its tab in the middle, or what the drill looks like, and the transport at the
 * bottom. They are in the window together with no page scroll, for the mouse and the touch density alike.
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
  touch: { top: 52, rail: 180, control: 44, row: 44, large: 56, text: 16 },
} as const;
type Density = keyof typeof DENSITY;

async function open(page: Page, width: number, height: number, density: Density = "mouse"): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript((d) => {
    document.addEventListener("DOMContentLoaded", () => document.documentElement.setAttribute("data-density", d));
  }, density);
  await openApp(page, { hash: "#/practice/scales" });
  await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
  await expect(page.locator(".explore-title")).toBeVisible();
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
const transport = (page: Page): Locator => page.locator('[data-screen="practice"] [data-part="transport"]');
const rail = (page: Page): Locator => page.locator(".explore-rail");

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
        if (instruments.some((q) => el.closest(q) !== null) || !el.checkVisibility() || el.matches("textarea, [data-control=readout], .explore-shape, .practice-strum .op-field-button, [data-part=presets] *")) continue;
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

const KINDS: readonly { name: string; ready: string; set(p: Page): Promise<unknown> }[] = [
  { name: "the keys", ready: ".practice-keyname-now", set: (p) => withSession(p, (s) => s.practice.commands.changeDrill("keys")) },
  { name: "a chord", ready: ".explore-shape svg", set: (p) => withSession(p, (s) => s.practice.commands.openTopic("chords")) },
  {
    name: "a progression of twelve bars",
    ready: ".practice-chart svg",
    set: (p) =>
      withSession(p, (s) => {
        s.practice.commands.openTopic("progressions");
        s.practice.commands.setStrumProgression("twelve-bar-blues");
      }),
  },
  { name: "the click", ready: '[data-part="accent-grid"]', set: (p) => withSession(p, (s) => s.practice.commands.changeDrill("click")) },
  {
    name: "the click with drums, speeding up and silent bars",
    ready: '[data-part="click-settings"]',
    set: (p) =>
      withSession(p, (s) => {
        const { commands } = s.practice;
        commands.changeDrill("click");
        commands.setDrumBeat("rock");
        commands.setTrainer({ step: 5, everyBars: 4, target: 120 });
        commands.setSilentBars({ play: 3, mute: 1 });
      }),
  },
];

for (const { width, height, density } of WINDOWS) {
  test(`${String(width)}x${String(height)} ${density}: every kind of drill fits the window, with the transport in it and every control at its density's size`, async ({ page }) => {
    await open(page, width, height, density);
    const sound = async (): Promise<void> => {
      await page.waitForTimeout(250);
      await page.evaluate(() => window.scrollTo(0, 0));
      const over = await page.evaluate(() => [document.documentElement.scrollWidth - window.innerWidth, document.documentElement.scrollHeight - window.innerHeight]);
      expect(over[0], "no scrolling sideways").toBeLessThanOrEqual(0);
      // A low window scrolls down to what does not fit; the transport stays where it is.
      if (height >= 830 && width >= 1000) expect(over[1], "no scrolling down").toBeLessThanOrEqual(1);
      const bar = await box(transport(page));
      expect(bar.y + bar.height, "the transport is in the window").toBeLessThanOrEqual(height + 0.5);
      expect((await audit(page)).small, `as large as the ${density} density asks`).toEqual([]);
      expect(await oversized(page, density), "no taller").toEqual([]);
    };
    await together([
      [
        "a scale",
        async () => {
          await sound();
          // On a low window the tab goes on under the transport, and the page scrolls to it.
          if (width >= 1000 && height >= 600) expect(misfits(await fitOf(page, PARTS), ["neck", "tab", "controls"]).filter((m) => !isMarkerLabel(m) && (height >= 700 || m !== "the page scrolls down"))).toEqual([]);
        },
      ],
      ...KINDS.map(
        (kind): Check => [
          kind.name,
          async () => {
            await kind.set(page);
            await expect(page.locator(kind.ready).first()).toBeVisible();
            await sound();
          },
        ],
      ),
    ]);
  });
}

for (const { width, height, density, rows } of [
  { width: 1484, height: 830, density: "mouse", rows: 3 },
  { width: 1024, height: 768, density: "touch", rows: 2 },
] as const) {
  test(`${String(width)}x${String(height)} ${density}: a chord has its strumming pattern and its shapes in sight with the neck, and its struck notes in one size`, async ({ page }) => {
    await open(page, width, height, density);
    await withSession(page, (s) => s.practice.commands.openTopic("chords"));
    const boxes = page.locator(".explore-shape");
    const strip = page.locator('[data-part="shapes"]');
    await expect(boxes).toHaveCount(6);
    // The boxes whose foot is in the strip, and whether more of them begin in it.
    const seen = (): Promise<{ whole: number; begun: number; over: number; pattern: number }> =>
      page.evaluate(() => {
        const at = document.querySelector('[data-part="shapes"]')!.getBoundingClientRect();
        const all = [...document.querySelectorAll(".explore-shape")].map((e) => e.getBoundingClientRect());
        const foot = Math.min(at.bottom, window.innerHeight) + 0.5;
        return { whole: all.filter((b) => b.bottom <= foot).length, begun: all.filter((b) => b.top < foot - 4).length, over: document.documentElement.scrollHeight - window.innerHeight, pattern: document.querySelectorAll('[data-part="pattern-grid"] [data-part="slot"]').length };
      });
    await expect.poll(seen).toEqual({ whole: 6, begun: 6, over: 0, pattern: 8 });
    await page.getByRole("button", { name: /^Start / }).click();
    const struck = page.locator('svg[data-neck] [data-part="duration"]');
    await expect.poll(() => struck.count()).toBeGreaterThan(3);
    expect(new Set(await struck.evaluateAll((els) => els.map((el) => el.getAttribute("r")))).size).toBe(1);
    // Every lowest note: a row each, as many as there is room for, and the edge of the next one.
    await withSession(page, (s) => s.explore.commands.setLowestNote("any"));
    await expect(boxes).toHaveCount(18);
    await expect.poll(seen).toEqual({ whole: 6 * rows, begun: 18, over: 0, pattern: 8 });
    await expect(strip).toBeInViewport({ ratio: 1 });
  });
}

test("1024x768 touch: a progression keeps its boxes, its strum and its neck in the window, playing or not, and is changed from lists", async ({ page }) => {
  await open(page, 1024, 768, "touch");
  await withSession(page, (s) => s.practice.commands.openTopic("progressions"));
  const steps = page.locator(".practice-prog-numeral");
  const parts = [".practice-chart", ".practice-grid", '[data-part="progression-neck"]'].map((q) => page.locator(q));
  const places = async (): Promise<number[]> => {
    for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
    return Promise.all(parts.map(async (part) => (await box(part)).y));
  };
  const still = await places();
  await page.getByRole("button", { name: /^Start / }).click();
  await expect(page.locator(".practice-chart[data-running]")).toBeVisible();
  expect(await places()).toEqual(still);
  await page.getByRole("button", { name: /^(Stop|Pause)/ }).click();
  await page.getByLabel("Key", { exact: true }).selectOption("D");
  await page.getByLabel("Add a chord").selectOption("Bm");
  await expect(steps).toHaveText(["I", "IV", "V", "vi"]);
  await expect(page.getByLabel("Add a chord")).toHaveValue("");
  await page.getByRole("button", { name: "Edit Bm, box 4" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(steps).toHaveText(["I", "IV", "V"]);
  // A shape is pinned where its box is edited, for there is no room for a pin on every box: its own has the mark.
  await page.getByRole("button", { name: "Edit G, box 2" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Pin this shape" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".practice-box").nth(1).locator('[data-part="pinned"]')).toBeVisible();
  await expect(page.getByLabel("Where on the neck")).toHaveValue("near");
  expect(await places()).toEqual(still);
  await page.getByLabel("Where on the neck").selectOption("low");
  await expect(page.locator('[data-part="pinned"]')).toHaveCount(0);
  // The link to the saved practice is wider than Save: the row stays one row, and the neck where it is.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("link", { name: "In Saved practice" })).toBeVisible();
  expect(await places()).toEqual(still);
});

test.describe("the pattern list", () => {
  {
    for (const { width, height, density } of [
      { width: 1470, height: 830, density: "mouse" },
      { width: 880, height: 510, density: "touch" },
    ] as const) {
      test(`at ${String(width)}x${String(height)}, ${density}: each pattern is one row, its level never wraps under its name`, async ({ page }) => {
        await open(page, width, height, density);
        await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
        await page.getByRole("button", { name: /^Strum: / }).click();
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

test.describe("pattern names and the rail at large text (a11y-dense-d3 4 and 5)", () => {
  const big = async (page: Page): Promise<void> => {
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await page.waitForTimeout(250);
  };
  {
    for (const { width, height, text, density } of [
      { width: 1470, height: 830, text: 100, density: "mouse" },
      { width: 2560, height: 1440, text: 200, density: "mouse" },
      { width: 880, height: 510, text: 200, density: "touch" },
    ] as const) {
      test(`${String(width)}x${String(height)} at ${String(text)} percent text, ${density}: no pattern's name is cut short, nor its "can play this"; a row wraps instead`, async ({ page }) => {
        await open(page, width, height, density);
        await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
        await page.getByRole("button", { name: /^Strum: / }).click();
        await expect(page.locator('[data-part="patterns"]')).toBeVisible();
        // Every pattern can be played, so that each row says so after its name.
        await withSession(page, (s) => {
          for (const p of s.practice.getState().strumming.patterns) if (!p.done) s.practice.commands.toggleDone(p.id);
        });
        await expect(page.locator(".practice-pattern-done")).not.toHaveCount(0);
        if (text === 200) await big(page);
        const cut = await page.locator(".practice-pattern-row").evaluateAll((rows) =>
          rows.flatMap((row) => {
            const r = row.getBoundingClientRect();
            return [...row.querySelectorAll<HTMLElement>(".practice-pattern-name, .practice-pattern-done")]
              .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > r.right + 0.5)
              .map((el) => el.textContent ?? "");
          }),
        );
        expect(cut).toEqual([]);
      });
    }
  }

  const KINDS = ["scale", "keys", "strumming", "click"] as const;
  for (const density of ["mouse"] as const) {
    test(`2560x1440, ${density}: the rail is there and nothing in it runs past its sides, for every kind of drill`, async ({ page }) => {
      await open(page, 2560, 1440, density);
      await big(page);
      for (const kind of KINDS) {
        await withSession(page, (s, k) => s.practice.commands.changeDrill(k), kind);
        await page.waitForTimeout(250);
        await expect(rail(page)).toHaveCount(1);
        const out = await rail(page).evaluate((r) => {
          const edge = r.getBoundingClientRect();
          const found: string[] = [];
          if (r.scrollWidth > r.clientWidth + 1) found.push(`the rail scrolls across: ${String(r.scrollWidth)} in ${String(r.clientWidth)}`);
          for (const el of r.querySelectorAll<HTMLElement>("*")) {
            if (el.closest("dialog, svg") !== null || !el.checkVisibility()) continue;
            const b = el.getBoundingClientRect();
            if (b.width === 0 || b.height === 0) continue;
            if (b.left < edge.left - 0.5 || b.right > edge.right + 0.5) found.push(`${el.tagName.toLowerCase()}.${el.className}: ${String(Math.round(b.left))} to ${String(Math.round(b.right))}`);
          }
          return found;
        });
        expect(out, kind).toEqual([]);
      }
    });
  }
});

test("the next key is said in the faded ink, not see-through (a11y-dense-d3 8)", async ({ page }) => {
  await open(page, 1470, 830);
  await withSession(page, (s) => s.practice.commands.changeDrill("keys"));
  const next = page.locator('[data-part="next-key"]').first();
  await expect(next).toBeVisible();
  const style = await next.evaluate((el) => ({ opacity: getComputedStyle(el).opacity, color: getComputedStyle(el).color }));
  expect(style).toEqual({ opacity: "1", color: rgb("faded") });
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

test("the picture at 1000x510: the neck, the whole tab and the one-row bar, no scroll", async ({ page }) => {
  await open(page, 1000, 510);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot("practice-1000x510.png", { animations: "disabled" });
});

test("the picture at 1470x830: the rail, the neck, the tab and the one-row bar", async ({ page }) => {
  await open(page, 1470, 830);
  await expect(page).toHaveScreenshot("practice-1470x830.png", { animations: "disabled" });
});
