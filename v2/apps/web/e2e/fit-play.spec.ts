import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, scaleOf, type FitReport } from "./support/fit";
import { sideways } from "./support/layout";

/**
 * What Play owes the fit rule of 04 section 3.1 (CX-05, CX-09): at every size
 * the neck, the tab and the play controls end inside the window with no page
 * scroll needed, and no text in them is smaller than 16 x S px. Play is put in
 * the state a player judges it in (a real song, paused at a bar) and then
 * measured with `support/fit.ts`.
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


const PARTS = { neck: 'svg[data-neck="overprint"]', tab: ".op-ribbon", controls: ".play-transport" } as const;

async function openPlay(page: Page, width: number, height: number, bar = 6): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page);
  const id = await withSession(
    page,
    async (s, file) => {
      const read = await s.library.commands.importFile(new File([file.text], `${file.name}.atex`));
      if (!read.ok) throw new Error(read.message);
      const added = await s.library.commands.acceptImport();
      if (!added.ok || added.id === undefined) throw new Error("not added");
      return added.id;
    },
    SONG,
  );
  await withSession(page, (s) => s.shell.commands.openScreen("play"));
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await withSession(page, (s, b) => s.play.commands.seekBar(b), bar);
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.locator(".play:not(.play-idle)")).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(250);
}

/**
 * What the rule asks: the three parts inside the window from the first screen, no text under 16 x S, nothing sideways. The page may go on below (settings and details scroll).
 * One exemption (J78, CX-03): a marker's label goes with its marker where the strings are closer than 26 px (a short window), and is then no smaller than 11 px.
 */
const unmet = async (page: Page, report: FitReport): Promise<string[]> => {
  const labels = await page.evaluate(() => [...document.querySelectorAll("svg[data-neck] [data-marker] text")].map((t) => t.textContent ?? ""));
  const exempt = (m: string): boolean => {
    const at = /^small text (.*): ([\d.]+) \(least/.exec(m);
    return at !== null && labels.includes(at[1] ?? "") && Number(at[2]) >= 11;
  };
  return misfits(report, ["neck", "tab", "controls"]).filter((m) => !m.startsWith("the page scrolls down") && !exempt(m));
};

for (const { width, height } of SIZES) {
  test.describe(`${String(width)}x${String(height)}`, () => {
    test("the neck, the tab and the controls end inside the window, and no text in them is under 16 x S", async ({ page }) => {
      await openPlay(page, width, height);
      const report = await fitOf(page, PARTS);
      expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    });

    test("the whole tab (six lines, digits and bar numbers) and the neck (with its fret numbers) are whole, one above the other, and end above the control row", async ({ page }) => {
      await openPlay(page, width, height);
      const k = await scaleOf(page);
      const box = await page.evaluate(() => {
        const at = (q: string): { top: number; bottom: number; height: number } => {
          const b = document.querySelector(q)?.getBoundingClientRect() ?? new DOMRect();
          return { top: b.top, bottom: b.bottom, height: b.height };
        };
        // The tab's own drawing: the staff, the digits and the bar numbers (the ribbon's box may hold the column's height).
        const drawn = [...document.querySelectorAll(".op-ribbon text")].map((e) => e.getBoundingClientRect());
        return {
          tab: at(".op-ribbon"),
          drawnTop: Math.min(...drawn.map((b) => b.top)),
          drawnBottom: Math.max(...drawn.map((b) => b.bottom)),
          neck: at('svg[data-neck="overprint"]'),
          bar: at(".play-transport"),
          first: at(".play-first"),
          docked: getComputedStyle(document.querySelector(".play-transport") as Element).position,
        };
      });
      // Nothing is cropped off the staff: the tab is 203 x S for six lines, and on a short window (CX-05) as tall as its bars need, never under 155 x S (the staff, its digits and the bar numbers).
      expect(box.tab.height, "the tab is whole").toBeGreaterThanOrEqual((height < 720 ? 155 : 203) * k - 1);
      expect(box.drawnTop, "the bar numbers are inside the tab's box").toBeGreaterThanOrEqual(box.tab.top - 4);
      expect(box.drawnBottom, "the tab's drawing ends inside its box").toBeLessThanOrEqual(box.tab.bottom + 2);
      expect(box.tab.bottom, "the tab ends above the neck").toBeLessThanOrEqual(box.neck.top + 1);
      expect(box.neck.bottom, "the neck and its fret numbers end above the control row").toBeLessThanOrEqual(box.bar.top + 1);
      // Where it has to scroll, the controls are not laid over the neck: they stand under it.
      expect(box.first.bottom, "the controls are in flow under the neck").toBeLessThanOrEqual(box.bar.top + 1);
    });

    test("they still do while it plays (the bend gauge is in the row)", async ({ page }) => {
      await openPlay(page, width, height, 2);
      await withSession(page, (s) => s.play.commands.play());
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(400);
      const report = await fitOf(page, PARTS);
      expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
      await withSession(page, (s) => s.play.commands.pause());
    });

    test("one control row: no control wraps its own label, the speed is an ordinary field, Stand view goes into More under 1000 px", async ({ page }) => {
      await openPlay(page, width, height);
      const row = await page.locator(".play-transport").evaluate((el) => {
        const own = (e: Element): boolean => e.closest(".play-more-stand") === null;
        const controls = [...el.querySelectorAll<HTMLElement>("button, label.op-toggle, .op-field-button")].filter((c) => own(c) && c.checkVisibility() && c.getBoundingClientRect().width > 0);
        const tops = new Set(controls.map((c) => { const b = c.getBoundingClientRect(); return Math.round((b.top + b.height / 2) / 16); }));
        // Each text node of a control is one line.
        const wrapped: string[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
          const host = n.parentElement;
          const text = n.textContent?.trim() ?? "";
          if (host === null || text === "" || !host.checkVisibility() || host.closest("[aria-hidden='true']") !== null) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4)));
          if (lines.size > 1) wrapped.push(text);
        }
        const speed = el.querySelector(".play-speed .op-field-value");
        return { rows: tops.size, wrapped, speedPx: speed === null ? 0 : Number.parseFloat(getComputedStyle(speed).fontSize), stand: [...el.querySelectorAll("[data-part='stage-toggle']")].filter((b) => b.checkVisibility()).length };
      });
      const k = await scaleOf(page);
      expect(row.wrapped, "no label on two lines").toEqual([]);
      expect(row.speedPx, "the speed readout is ordinary size").toBeGreaterThan(0);
      expect(row.speedPx).toBeLessThanOrEqual(20 * k + 0.5);
      // One row from 1000 px; at 744 it may wrap to two, if the rule above still holds.
      expect(row.rows, `rows of controls: ${String(row.rows)}`).toBeLessThanOrEqual(width >= 1000 ? 1 : 2);
      expect(row.stand, "Stand view in the row").toBe(width >= 1000 ? 1 : 0);
      if (width < 1000) {
        await page.getByRole("button", { name: /^More/ }).click();
        await expect(page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Stand view" })).toBeVisible();
      }
    });

    test("the tab keeps its digits at S, and shows the playhead near the left where S is more than 1", async ({ page }) => {
      await openPlay(page, width, height);
      const k = await scaleOf(page);
      const tab = await page.locator(".op-ribbon").evaluate((el) => {
        const r = el.getBoundingClientRect();
        const head = document.querySelector(".op-ribbon-playhead")?.getBoundingClientRect();
        return { zoom: Number.parseFloat(getComputedStyle(el).zoom) || 1, share: head === undefined ? -1 : (head.left - r.left) / r.width };
      });
      expect(tab.zoom, "the tab is drawn at S, never smaller").toBeCloseTo(k, 2);
      if (k > 1.005) expect(tab.share, "the playhead stands near the left").toBeLessThan(0.14);
      else expect(tab.share, "the playhead stands where it did").toBeGreaterThan(0.25);
    });

    test(`${width >= 1400 ? "a column beside the tab holds the song details, the shape and the finger legend" : "the shape and the finger legend are under the controls"}`, async ({ page }) => {
      await openPlay(page, width, height);
      const place = await page.evaluate(() => {
        const box = (q: string): { left: number; right: number; top: number; bottom: number } | null => {
          const el = document.querySelector(q);
          if (el === null || !el.checkVisibility()) return null;
          const b = el.getBoundingClientRect();
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
        };
        return { side: box(".play-side"), tab: box(".op-ribbon"), lens: box(".play-lens"), bar: box(".play-transport"), title: box(".play-side .play-title"), legend: box(".play-side .op-legend"), neck: box("svg[data-neck]") };
      });
      if (width >= 1400) {
        expect(place.side, "the column").not.toBeNull();
        expect(place.side?.left ?? 0, "beside the tab, on its right").toBeGreaterThanOrEqual((place.tab?.right ?? 0) - 1);
        expect(place.title, "with the title").not.toBeNull();
        expect(place.legend, "and the finger legend").not.toBeNull();
        const count = await withSession(page, (s) => s.play.getState().nowPlaying?.barCount ?? 0);
        await expect(page.locator(".play-side")).toContainText(`Bar 6 of ${String(count)}`);
        await expect(page.locator(".play-side")).toContainText("Key");
        await expect(page.locator(".play-side")).toContainText("Tempo");
        await expect(page.locator(".play-side")).toContainText("Shape on the neck");
      } else {
        expect(place.side, "no column").toBeNull();
        expect(place.lens, "the shape is on the page").not.toBeNull();
        expect(place.lens?.top ?? 0, "under the controls").toBeGreaterThanOrEqual((place.bar?.bottom ?? 0) - 1);
      }
    });
  });
}

test("on a tall window the play area is centered: what is left of the height is split evenly above and below", async ({ page }) => {
  await openPlay(page, 3840, 1800);
  const gaps = await page.evaluate(() => {
    const first = document.querySelector(".play-first")?.getBoundingClientRect();
    const top = document.querySelector(".shell-top")?.getBoundingClientRect();
    const last = [...document.querySelectorAll(".play-transport, .play-below")].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().bottom);
    if (first === undefined || top === undefined) throw new Error("no play area");
    return { above: first.top - top.bottom, below: window.innerHeight - Math.max(...last), scrolls: document.documentElement.scrollHeight > window.innerHeight + 1, sh: document.documentElement.scrollHeight, parts: [".play-first", ".play-top", ".play-ribbon", ".play-neck", ".play-inspector", ".play-inspector-inner", ".play-transport", ".play-below"].map((q) => `${q}:${document.querySelector(q)?.getBoundingClientRect().height}`) };
  });
  expect(gaps.scrolls, JSON.stringify(gaps)).toBe(false);
  expect(gaps.above, "paper above the play area " + JSON.stringify(gaps)).toBeGreaterThan(20);
  expect(Math.abs(gaps.above - gaps.below), `above ${String(gaps.above)}, below ${String(gaps.below)}`).toBeLessThanOrEqual(3);
});

test("on a short window the loop ends, their A and B badges, the playhead and the position slider stay whole inside the trimmed tab", async ({ page }) => {
  for (const bar of [2, 6, 11]) {
    await openPlay(page, 1000, 510, bar);
    await withSession(page, (s, b) => s.play.commands.setLoopBars(b, b + 1), bar);
    await page.waitForTimeout(300);
    const boxes = await page.evaluate(() => {
      const r = (e: Element | null): { top: number; bottom: number; left: number; right: number } | null => {
        const b = e?.getBoundingClientRect();
        return b === undefined ? null : { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      };
      const ribbon = r(document.querySelector(".op-ribbon"));
      const ends = [...document.querySelectorAll(".op-ribbon-handle")].map((h) => ({ target: r(h), badge: r(h.querySelector("span")) }));
      return { ribbon, ends, playhead: r(document.querySelector(".op-ribbon-playhead")), seek: r(document.querySelector(".op-ribbon-seek")) };
    });
    const within = (b: { top: number; bottom: number } | null, label: string): void => {
      expect(b, label).not.toBeNull();
      expect(b?.top ?? 0, `${label} top, bar ${String(bar)}`).toBeGreaterThanOrEqual((boxes.ribbon?.top ?? 0) - 0.5);
      expect(b?.bottom ?? 0, `${label} bottom, bar ${String(bar)}`).toBeLessThanOrEqual((boxes.ribbon?.bottom ?? 0) + 0.5);
    };
    expect(boxes.ends).toHaveLength(2);
    for (const end of boxes.ends) {
      within(end.target, "the end's target and its focus ring");
      within(end.badge, "the badge");
    }
    within(boxes.playhead, "the playhead");
    within(boxes.seek, "the position slider");
  }
});

/** Where the whole of Play (the form grid under the controls too) is kept in the window, the page does not scroll at all. */
const WHOLE = new Set(["744x1000", "1920x1460", "2560x1440", "3840x1460"]);

test("Play never page-scrolls for the tab, the neck or the controls: where the window holds the whole page it does not scroll, and elsewhere the page goes on only as far as the form grid under the controls", async ({ page }) => {
  for (const { width, height } of SIZES) {
    const size = `${String(width)}x${String(height)}`;
    await openPlay(page, width, height);
    const m = await page.evaluate(() => ({
      page: document.documentElement.scrollHeight,
      window: innerHeight,
      controls: document.querySelector(".play-transport")?.getBoundingClientRect().bottom ?? 0,
      below: document.querySelector(".play-below")?.getBoundingClientRect().bottom ?? 0,
    }));
    expect(m.controls, `${size}: the controls are in the first screen`).toBeLessThanOrEqual(m.window + 1);
    expect(m.page, `${size}: nothing but the form grid makes the page longer`).toBeLessThanOrEqual(Math.max(m.window, m.below) + 1);
    if (WHOLE.has(size)) expect(m.page, `${size}: the page does not scroll`).toBeLessThanOrEqual(m.window + 1);
  }
});

test("bigger on big screens: at 1920x1460 the tab and the neck are at least 1.4 times as tall as at 1200x830", async ({ page }) => {
  const heights = async (width: number, height: number): Promise<{ tab: number; neck: number }> => {
    await openPlay(page, width, height);
    return page.evaluate(() => ({ tab: document.querySelector(".op-ribbon")?.getBoundingClientRect().height ?? 0, neck: document.querySelector('svg[data-neck="overprint"]')?.getBoundingClientRect().height ?? 0 }));
  };
  const small = await heights(1200, 830);
  const big = await heights(1920, 1460);
  expect(big.tab / small.tab, JSON.stringify({ small, big })).toBeGreaterThanOrEqual(1.4);
  expect(big.neck / small.neck, JSON.stringify({ small, big })).toBeGreaterThanOrEqual(1.4);
});

test("at 1000x510 Play fits in every bar, including one with a mark beside a bar number: the strings are between 20 and 26 px apart and the controls are in the first screen", async ({ page }) => {
  for (const bar of [1, 2, 6, 11]) {
    await openPlay(page, 1000, 510, bar);
    const m = await page.evaluate(() => {
      const y = (n: number): number => {
        const b = document.querySelector(`svg[data-neck] [data-string-line="${String(n)}"]`)?.getBoundingClientRect();
        return b === undefined ? 0 : (b.top + b.bottom) / 2;
      };
      return { spacing: (y(6) - y(1)) / 5, controls: document.querySelector(".play-transport")?.getBoundingClientRect().bottom ?? 0, tab: document.querySelector(".op-ribbon")?.getBoundingClientRect().height ?? 0 };
    });
    expect(m.spacing, `bar ${String(bar)}: strings between 20 and 26 px apart`).toBeGreaterThanOrEqual(19.9);
    expect(m.spacing, `bar ${String(bar)}`).toBeLessThanOrEqual(26.1);
    expect(m.controls, `bar ${String(bar)}: the controls end in the window`).toBeLessThanOrEqual(510.5);
    expect(m.tab, `bar ${String(bar)}: the tab keeps its digits and is never squeezed`).toBeGreaterThanOrEqual(155);
    const report = await fitOf(page, PARTS);
    expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
  }
});

test("at 1000x510, bars 2 and 6: no two markers' drawn circles (rings included) touch, and no finger badge covers another marker", async ({ page }) => {
  for (const bar of [2, 6]) {
    await openPlay(page, 1000, 510, bar);
    const m = await page.evaluate(() => {
      const circles: { id: string; x: number; y: number; r: number }[] = [];
      const badges: { id: string; left: number; right: number; top: number; bottom: number }[] = [];
      [...document.querySelectorAll("svg[data-neck] [data-marker]")].forEach((g, i) => {
        const id = `${g.getAttribute("data-key") ?? ""}#${String(i)}`;
        for (const c of g.querySelectorAll('[data-part="disc"], [data-part="ring"]')) {
          const b = c.getBoundingClientRect();
          circles.push({ id, x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2, r: Math.max(b.width, b.height) / 2 });
        }
        const f = g.querySelector('[data-part="finger"]')?.getBoundingClientRect();
        if (f !== undefined) badges.push({ id, left: f.left, right: f.right, top: f.top, bottom: f.bottom });
      });
      // A sounding note's duration ring is drawn apart from its marker, round the same spot (stroke included).
      for (const d of document.querySelectorAll('svg[data-neck] [data-part="duration"]')) {
        const b = d.getBoundingClientRect();
        const w = Number(d.getAttribute('stroke-width') ?? 0) / 2;
        const [x, y] = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
        const host = circles.find((c) => Math.hypot(c.x - x, c.y - y) < 4);
        if (host !== undefined) circles.push({ id: host.id, x, y, r: Math.max(b.width, b.height) / 2 + w });
      }
      return { circles, badges };
    });
    // Each marker's drawn circle is the largest of its own (the disc and its ring): compare marker with marker.
    const outer = new Map<string, { x: number; y: number; r: number }>();
    for (const c of m.circles) if ((outer.get(c.id)?.r ?? 0) < c.r) outer.set(c.id, c);
    const all = [...outer.entries()];
    expect(all.length, `bar ${String(bar)}: markers are drawn`).toBeGreaterThan(3);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const [a, b] = [all[i]?.[1], all[j]?.[1]];
        if (a === undefined || b === undefined) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        // Two markers on one spot are one note drawn twice (a context ring under a sounding note): not neighbors.
        if (d < 4) continue;
        expect(d - a.r - b.r, `bar ${String(bar)}: ${all[i]?.[0] ?? ""} and ${all[j]?.[0] ?? ""}`).toBeGreaterThanOrEqual(1.5);
      }
    }
    for (const badge of m.badges) {
      for (const [id, c] of all) {
        if (id === badge.id) continue;
        const own = outer.get(badge.id);
        if (own !== undefined && Math.hypot(own.x - c.x, own.y - c.y) < 4) continue;
        const [nx, ny] = [Math.min(Math.max(c.x, badge.left), badge.right), Math.min(Math.max(c.y, badge.top), badge.bottom)];
        expect(Math.hypot(nx - c.x, ny - c.y), `bar ${String(bar)}: the badge of ${badge.id} over ${id}`).toBeGreaterThanOrEqual(c.r - 0.5);
      }
    }
  }
});
