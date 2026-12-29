import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { fitOf, misfits, scaleOf, WINDOWS, type FitReport } from "./support/fit";
import { sideways } from "./support/layout";
import { together } from "./support/together";

/**
 * What Play owes the fit rule of 04 section 3.1 (CX-05, CX-09) in the layout of
 * section 3.2 (DX-09): at every size, with a mouse and on touch, the neck, the
 * tab and the play controls end inside the window with no page scroll needed;
 * the music's text is no smaller than 16 x S px and the chrome's has the fixed
 * sizes of its density (DX-01, DX-02). Play is put in the state a player judges
 * it in (a real song, paused at a bar) and then measured with `support/fit.ts`.
 */
test.use({ deviceScaleFactor: 1 });

/** Each size once, for what does not depend on the pointer. */
const SIZES = WINDOWS.filter((w) => w.density === "mouse");

type Density = "mouse" | "touch";
const DENSITIES: readonly Density[] = ["mouse", "touch"];

const PARTS = { neck: 'svg[data-neck="overprint"]', tab: ".op-ribbon", controls: ".play-transport" } as const;

async function openPlay(page: Page, width: number, height: number, bar = 6, density: Density = "mouse"): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page);
  // The chrome's density, forced on the root (DX-02).
  await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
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

/**
 * The neck's share of the window (its drawing's area over the window's), with a mouse, before the dense pass (v2-ui
 * with the shared layer D1, measured 2026-12-22) and in the approved mock (docs/ux-dense/NOTES.md, which has no 744 or
 * 2560 frame). DX-09: Play meets or beats today's share at every size.
 */
const SHARE_TODAY: Record<string, number> = { "1000x510": 40.6, "1470x830": 40.1, "1920x1460": 36.6, "3840x1460": 40.4 };
/** The same on touch at the smallest window, where the info row and the transport are 44 px controls. */
const SHARE_TODAY_TOUCH: Record<string, number> = { "1000x510": 39.1 };

for (const { width, height, density } of WINDOWS) {
  const size = `${String(width)}x${String(height)}`;
  // On a short window (under 720 high), with either density, the shape's name and the finger legend wait in More, so that the info row is one line and
  // the neck keeps its room (DX-09): with them the row is two lines at 1000 px (the facts, Stay and the legend alone are wider than the row). Stay on
  // this shape stays in the row with a mouse; on touch it waits in More too (the facts, the track and Stay as 44 px controls are wider than the row).
  const folded = height < 720;
  const stayAway = folded && density === "touch";
  // One line: the density's control and the row's padding.
  const oneLine = density === "touch" ? 56 : 44;

  test(`${size} ${density}: Play fits the window`, async ({ page }) => {
    await openPlay(page, width, height, 6, density);
    await together([
      ["the neck, the tab and the controls end inside the window; the music's text is at least 16 x S and the chrome's its density's", async () => {
        const report = await fitOf(page, PARTS);
        expect(report.density).toBe(density);
        expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      }],

      ["the info row, the whole tab (six lines, digits and bar numbers), the neck (with its fret numbers) and the control row stand one under another, from right under the top bar", async () => {
        const k = await scaleOf(page);
        const box = await page.evaluate(() => {
          const at = (q: string): { top: number; bottom: number; height: number } => {
            const b = document.querySelector(q)?.getBoundingClientRect() ?? new DOMRect();
            return { top: b.top, bottom: b.bottom, height: b.height };
          };
          const drawn = [...document.querySelectorAll(".op-ribbon text")].map((e) => e.getBoundingClientRect());
          return {
            top: at(".shell-top"),
            info: at(".play-info"),
            tab: at(".op-ribbon"),
            drawnTop: Math.min(...drawn.map((b) => b.top)),
            drawnBottom: Math.max(...drawn.map((b) => b.bottom)),
            neck: at('svg[data-neck="overprint"]'),
            bar: at(".play-transport"),
            first: at(".play-first"),
          };
        });
        // Content starts right under the top bar (DX-05, DX-09): no vertical centering.
        expect(box.info.top - box.top.bottom, "the info row is right under the top bar").toBeLessThanOrEqual(1);
        expect(box.info.bottom, "the info row ends above the tab").toBeLessThanOrEqual(box.tab.top + 1);
        // Nothing is cropped off the staff: the tab is 203 x S for six lines, and on a short window (CX-05) as tall as its bars need, never under 155 x S. Touch at 1000 x 510 keeps it too (DX-09).
        expect(box.tab.height, "the tab is whole").toBeGreaterThanOrEqual((height < 720 ? 155 : 203) * k - 1);
        expect(box.drawnTop, "the bar numbers are inside the tab's box").toBeGreaterThanOrEqual(box.tab.top - 4);
        expect(box.drawnBottom, "the tab's drawing ends inside its box").toBeLessThanOrEqual(box.tab.bottom + 2);
        expect(box.tab.bottom, "the tab ends above the neck").toBeLessThanOrEqual(box.neck.top + 1);
        expect(box.neck.bottom, "the neck and its fret numbers end above the control row").toBeLessThanOrEqual(box.bar.top + 1);
        expect(box.first.bottom, "the controls are in flow under the neck").toBeLessThanOrEqual(box.bar.top + 1);
      }],

      [folded ? "no song map on a short window" : "the song map stands between the neck and the control row, inside the window and the width of the screen", async () => {
        const map = await page.evaluate(() => {
          const at = (q: string): DOMRect | undefined => document.querySelector(q)?.getBoundingClientRect();
          // The map and the room over it for the ends of a loop.
          const [m, neck, bar, play] = [at(".play-map-wrap"), at('svg[data-neck="overprint"]'), at(".play-transport"), at(".play")];
          if (m === undefined || neck === undefined || bar === undefined || play === undefined) return null;
          return { above: m.top - neck.bottom, below: bar.top - m.bottom, height: m.height, short: play.width - m.width, end: m.bottom - innerHeight };
        });
        if (folded) {
          expect(map).toBeNull();
          return;
        }
        expect(map, "the map shows").not.toBeNull();
        expect(map?.above, "under the neck").toBeGreaterThanOrEqual(-1);
        expect(map?.below, "over the controls").toBeGreaterThanOrEqual(-1);
        expect(map?.height).toBeGreaterThanOrEqual(density === "touch" ? 44 : 24);
        expect(map?.short, "as wide as the screen").toBeLessThanOrEqual(1);
        expect(map?.end, "in the window").toBeLessThanOrEqual(0);
      }],

      ["they still do while it plays (the bend gauge is in the row)", async () => {
        await withSession(page, (s) => s.play.commands.seekBar(2));
        await withSession(page, (s) => s.play.commands.play());
        await withSession(page, (s) => s.shell.commands.dismissToast());
        await page.waitForTimeout(400);
        const report = await fitOf(page, PARTS);
        expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
        await withSession(page, (s) => s.play.commands.pause());
        // With a loop set too: the ends on the tab and on the map take no room that was not kept.
        await withSession(page, (s) => s.play.commands.setLoopBars(3, 10));
        await page.waitForTimeout(200);
        const looped = await fitOf(page, PARTS);
        expect(await unmet(page, looped), JSON.stringify(looped.parts)).toEqual([]);
        expect(await sideways(page), "with a loop set").toBeLessThanOrEqual(0);
        await withSession(page, (s) => s.play.commands.clearLoop());
        await withSession(page, (s) => s.play.commands.seekBar(6));
      }],

      ["one control row of the density's controls: none wraps its label, the speed is an ordinary field, Stand view goes into More under 1000 px", async () => {
        const row = await page.locator(".play-transport").evaluate((el) => {
          const own = (e: Element): boolean => e.closest(".play-more-stand") === null;
          const controls = [...el.querySelectorAll<HTMLElement>("button, label.op-toggle, .op-field-button")].filter((c) => own(c) && c.checkVisibility() && c.getBoundingClientRect().width > 0);
          const tops = new Set(
            controls.map((c) => {
              const b = c.getBoundingClientRect();
              return Math.round((b.top + b.height / 2) / 16);
            }),
          );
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
          return {
            rows: tops.size,
            wrapped,
            heights: controls.map((c) => `${(c.getAttribute("aria-label") ?? c.textContent ?? "").trim().slice(0, 16)}: ${String(Math.round(c.getBoundingClientRect().height * 10) / 10)}`),
            speedPx: speed === null ? 0 : Number.parseFloat(getComputedStyle(speed).fontSize),
            stand: [...el.querySelectorAll("[data-part='stage-toggle']")].filter((b) => b.checkVisibility()).length,
          };
        });
        expect(row.wrapped, "no label on two lines").toEqual([]);
        // DX-02: every control of the row is the density's control, 32 px with a mouse and 44 on touch: no larger, no smaller.
        const h = density === "touch" ? 44 : 32;
        for (const line of row.heights) {
          const px = Number(line.split(": ").pop());
          expect(Math.abs(px - h), `${line} (the density's ${String(h)} px)`).toBeLessThanOrEqual(1);
        }
        expect(row.speedPx, "the speed readout is ordinary size").toBeGreaterThan(0);
        expect(row.speedPx).toBeLessThanOrEqual(20);
        expect(row.rows, `rows of controls: ${String(row.rows)}`).toBeLessThanOrEqual(width >= 1000 ? 1 : 2);
        expect(row.stand, "Stand view in the row").toBe(width >= 1000 ? 1 : 0);
        if (width < 1000) {
          await page.getByRole("button", { name: /^More/ }).click();
          await expect(page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Stand view" })).toBeVisible();
          await page.keyboard.press("Escape");
        }
      }],

      ["the tab keeps its digits at S, and the playhead stands a quarter of the way across (DX-09)", async () => {
        const k = await scaleOf(page);
        const tab = await page.locator(".op-ribbon").evaluate((el) => {
          const r = el.getBoundingClientRect();
          const head = document.querySelector(".op-ribbon-playhead")?.getBoundingClientRect();
          return { zoom: Number.parseFloat(getComputedStyle(el).zoom) || 1, share: head === undefined ? -1 : (head.left - r.left) / r.width };
        });
        expect(tab.zoom, "the tab is drawn at S, never smaller").toBeCloseTo(k, 2);
        expect(tab.share, "the playhead at a quarter").toBeGreaterThan(0.22);
        expect(tab.share).toBeLessThan(0.28);
      }],

      [`one info row: the title, the bar, the key, the tempo${stayAway ? ", with the shape on the neck, Stay on this shape and the finger legend in More (a short touch window)" : folded ? ", Stay on this shape, with the shape on the neck and the finger legend in More (a short window)" : ", the shape on the neck, Stay on this shape and the finger legend"}; no column beside the tab`, async () => {
        await expect(page.locator(".play-inspector, .play-side")).toHaveCount(0);
        const info = page.locator(".play-info");
        const count = await withSession(page, (s) => s.play.getState().nowPlaying?.barCount ?? 0);
        await expect(info.locator("h1")).toContainText("Slow river");
        await expect(info).toContainText(`Bar 6 of ${String(count)}`);
        await expect(info).toContainText("Key");
        await expect(info).toContainText("Tempo");
        const stay = info.getByRole("checkbox", { name: /Stay on this shape/ });
        const legend = info.locator(".op-legend");
        const infoHeight = await info.evaluate((el) => el.getBoundingClientRect().height);
        if (folded) {
          await expect(info).not.toContainText("Shape on the neck");
          if (stayAway) await expect(stay).toHaveCount(0);
          else await expect(stay).toBeVisible();
          await expect(legend).toHaveCount(0);
          expect(infoHeight, "one line").toBeLessThanOrEqual(oneLine);
          await page.getByRole("button", { name: /^More/ }).click();
          const more = page.getByRole("dialog", { name: "More" });
          await expect(more).toContainText("Shape on the neck");
          await expect(more.getByRole("checkbox", { name: /Stay on this shape/ })).toHaveCount(stayAway ? 1 : 0);
          await expect(more.locator(".op-legend")).toBeVisible();
        } else {
          await expect(info).toContainText("Shape on the neck");
          await expect(stay).toBeVisible();
          await expect(legend).toBeVisible();
        }
        await page.keyboard.press("Escape");
      }],

      ["the neck's share of the window meets or beats today's (DX-09), with the window that follows the music, or the whole neck where it fits at 4 to 1 (J82)", async () => {
        if (density === "mouse") {
          const frets = await withSession(page, (s) => s.play.frame.get()?.neck.frets ?? null);
          // The whole neck where its narrowest fret still holds a marker: from about 1840 px of the drawing at S 1, so only 3840 x 1460 here.
          if (size === "3840x1460") expect(frets, "the whole neck").toEqual({ loFret: 0, hiFret: 24 });
          else expect((frets?.hiFret ?? 0) - (frets?.loFret ?? 0), "the window that follows the music").toBeLessThanOrEqual(18);
        }
        const today = (density === "mouse" ? SHARE_TODAY : SHARE_TODAY_TOUCH)[size];
        if (today === undefined) return;
        const share = await page.evaluate(() => {
          const b = document.querySelector('svg[data-neck="overprint"]')?.getBoundingClientRect();
          // The chords bar by bar are over the controls (Drew, 2026-12-29), in the window and no longer under it: their height is the neck's to give, and no more than that.
          const chords = document.querySelector(".play-chords")?.getBoundingClientRect().height ?? 0;
          return b === undefined ? 0 : (100 * b.width * (b.height + chords)) / (innerWidth * innerHeight);
        });
        expect(share).toBeGreaterThanOrEqual(today - 0.2);
      }],

      // Last: it puts the screen on a session of its own.
      [`Track and Import notes are in reach with no scroll: ${folded ? "Track at the end of the info row, the notes in More, whose face says how many; the row stays one line and the controls in the window" : "both one press away, in the window"}`, async () => {
        await page.evaluate('import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, play: { warningCount: 2 } }))');
        await withSession(page, (s) => s.shell.commands.dismissToast());
        await page.waitForTimeout(300);
        // From the first screen: a press in an earlier check may have scrolled the page to its control.
        await page.evaluate(() => window.scrollTo(0, 0));
        if (folded) {
          const row = await page.evaluate(() => ({
            info: document.querySelector(".play-info")?.getBoundingClientRect().height ?? 0,
            bar: document.querySelector(".play-transport")?.getBoundingClientRect().bottom ?? 0,
            inner: innerHeight,
          }));
          expect(row.info, "the info row is one line").toBeLessThanOrEqual(oneLine);
          expect(row.bar, "the controls end inside the window").toBeLessThanOrEqual(row.inner);
          await expect(page.locator(".play-info").getByRole("button", { name: /^Import notes/ })).toHaveCount(0);
          // Track keeps its name for a screen reader; its caption is not drawn.
          await expect(page.locator(".play-info .play-head-actions .op-field-caption")).toHaveCount(0);
        }
        const more = page.getByRole("button", { name: /^More/ });
        if (folded) await expect(more).toContainText("2 import notes");
        for (const name of folded ? [/^Track:/, /^More, 2 import notes/] : [/^Track:/, /^Import notes \(2\)/]) {
          const button = page.getByRole("button", { name });
          await expect(button).toBeVisible();
          const box = await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, inner: { width: innerWidth, height: innerHeight }, scrolled: scrollY };
          });
          expect(box.scrolled, "the page is not scrolled").toBe(0);
          expect(box.top, JSON.stringify(box)).toBeGreaterThanOrEqual(0);
          expect(box.left, JSON.stringify(box)).toBeGreaterThanOrEqual(0);
          expect(box.bottom, `inside the window: ${JSON.stringify(box)}`).toBeLessThanOrEqual(box.inner.height);
          expect(box.right, `inside the window: ${JSON.stringify(box)}`).toBeLessThanOrEqual(box.inner.width);
        }
        if (folded) {
          await more.click();
          await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Import notes (2)" }).click();
          await expect(page.getByRole("dialog", { name: "Import notes" })).toBeVisible();
        }
      }],
    ]);
  });
}

/**
 * The boxes of the info row that hold words: the title, the artist's line, each fact, the shape's caption and name,
 * Stay on this shape, each finger of the legend and its note, and the track and import buttons.
 */
const INFO_BOXES = [
  ".play-info .play-title-text",
  ".play-info .play-head-title p",
  ".play-info .play-fact",
  ".play-info .play-lens-caption",
  ".play-info .play-lens-text",
  ".play-info .op-toggle-field",
  ".play-info .op-legend li",
  ".play-info .op-legend p",
  ".play-info .play-head-actions > :not(.play-hidden)",
].join(", ");

/** Where the boxes of the info row overlap, are cut short, or reach past the row: what large text must not do (a11y). */
const infoFaults = async (page: Page, large: boolean): Promise<string[]> =>
  page.evaluate(
    ({ q, large: big }) => {
      const row = document.querySelector(".play-info")?.getBoundingClientRect();
      if (row === undefined) return ["no info row"];
      const els = [...document.querySelectorAll<HTMLElement>(q)].filter((el) => el.checkVisibility());
      const name = (el: Element): string => `${el.className || el.tagName} "${(el.textContent ?? "").trim().slice(0, 20)}"`;
      const out: string[] = [];
      const boxes = els.map((el) => ({ el, r: el.getBoundingClientRect() }));
      for (let i = 0; i < boxes.length; i += 1) {
        const a = boxes[i];
        if (a === undefined) continue;
        if (a.r.left < row.left - 1 || a.r.right > row.right + 1) out.push(`${name(a.el)} reaches past the row`);
        for (let j = i + 1; j < boxes.length; j += 1) {
          const b = boxes[j];
          if (b === undefined || a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (x > 1 && y > 1) out.push(`${name(a.el)} over ${name(b.el)}`);
        }
      }
      // With large text the facts, the shape's name and the artist's line wrap: nothing is cut with an ellipsis.
      if (big)
        for (const el of document.querySelectorAll<HTMLElement>(".play-info .play-fact-value, .play-info .play-lens-text, .play-info .play-head-title p"))
          if (el.checkVisibility() && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) out.push(`${name(el)} is cut`);
      return out;
    },
    { q: INFO_BOXES, large },
  );

for (const { width, height, density } of [
  { width: 1000, height: 510, density: "mouse" },
  { width: 1000, height: 510, density: "touch" },
  { width: 1470, height: 830, density: "mouse" },
  { width: 1920, height: 1460, density: "mouse" },
] as const) {
  test(`${String(width)}x${String(height)} ${density}, at 100% and 200% text: no two boxes of the info row overlap, none reaches past it, and with large text the facts, the shape and the artist wrap instead of being cut`, async ({ page }) => {
    await openPlay(page, width, height, 6, density);
    await page.evaluate('import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, play: { warningCount: 2 } }))');
    await withSession(page, (s) => s.shell.commands.dismissToast());
    for (const text of [100, 200]) {
      if (text !== 100) await page.addStyleTag({ content: `html { font-size: ${String(text)}%; }` });
      await page.waitForTimeout(400);
      expect(await infoFaults(page, text > 100), `${String(text)}%`).toEqual([]);
      expect(await sideways(page), `${String(text)}%`).toBeLessThanOrEqual(0);
    }
  });
}

test("at 200% text on a short touch window the finger legend in More wraps inside the sheet", async ({ page }) => {
  await openPlay(page, 1000, 510, 6, "touch");
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /^More/ }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.locator(".op-legend")).toBeVisible();
  const fit = await sheet.evaluate((el) => {
    const body = el.querySelector(".op-sheet-body")?.getBoundingClientRect();
    const items = [...el.querySelectorAll(".op-legend li, .op-legend p")].map((i) => i.getBoundingClientRect());
    return { right: body?.right ?? 0, left: body?.left ?? 0, most: Math.max(...items.map((r) => r.right)), least: Math.min(...items.map((r) => r.left)), scroll: el.scrollWidth - el.clientWidth };
  });
  expect(fit.most, JSON.stringify(fit)).toBeLessThanOrEqual(fit.right + 1);
  expect(fit.least, JSON.stringify(fit)).toBeGreaterThanOrEqual(fit.left - 1);
  expect(fit.scroll, "the sheet does not scroll sideways").toBeLessThanOrEqual(0);
});

test("on a tall window the play area starts right under the top bar, and the controls follow the neck, with no blank between them", async ({ page }) => {
  await openPlay(page, 3840, 1800);
  const gaps = await page.evaluate(() => {
    const top = document.querySelector(".shell-top")?.getBoundingClientRect();
    const info = document.querySelector(".play-info")?.getBoundingClientRect();
    const neck = document.querySelector(".play-neck")?.getBoundingClientRect();
    const bar = document.querySelector(".play-transport")?.getBoundingClientRect();
    if (top === undefined || info === undefined || neck === undefined || bar === undefined) throw new Error("no play area");
    return { above: info.top - top.bottom, spare: bar.top - neck.bottom, below: window.innerHeight - bar.bottom, scrolls: document.documentElement.scrollHeight > window.innerHeight + 1 };
  });
  expect(gaps.scrolls, JSON.stringify(gaps)).toBe(false);
  expect(gaps.above, "no paper above the play area").toBeLessThanOrEqual(1);
  expect(gaps.spare, "only the song map stands between the neck and the controls").toBeLessThan(200);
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

test("Play never page-scrolls: the tab, the neck, the chords bar by bar and the controls fit the window, with the controls the lowest thing on the page", async ({ page }) => {
  for (const { width, height } of SIZES) {
    const size = `${String(width)}x${String(height)}`;
    await openPlay(page, width, height);
    const m = await page.evaluate(() => ({
      page: document.documentElement.scrollHeight,
      window: innerHeight,
      controls: document.querySelector(".play-transport")?.getBoundingClientRect().bottom ?? 0,
      chords: document.querySelector(".play-chords")?.getBoundingClientRect().bottom ?? 0,
      top: document.querySelector(".play-transport")?.getBoundingClientRect().top ?? 0,
    }));
    expect(m.controls, `${size}: the controls are in the first screen`).toBeLessThanOrEqual(m.window + 1);
    expect(m.chords, `${size}: the chords are over the controls`).toBeLessThanOrEqual(m.top + 1);
    expect(m.page, `${size}: the page does not scroll`).toBeLessThanOrEqual(m.window + 1);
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

test("at 1000x510 Play fits in every bar, including one with a mark beside a bar number: the strings are at least 20 px apart (CX-03) and the controls are in the first screen", async ({ page }) => {
  for (const bar of [1, 2, 6, 11]) {
    await openPlay(page, 1000, 510, bar);
    const m = await page.evaluate(() => {
      const y = (n: number): number => {
        const b = document.querySelector(`svg[data-neck] [data-string-line="${String(n)}"]`)?.getBoundingClientRect();
        return b === undefined ? 0 : (b.top + b.bottom) / 2;
      };
      return { spacing: (y(6) - y(1)) / 5, controls: document.querySelector(".play-transport")?.getBoundingClientRect().bottom ?? 0, tab: document.querySelector(".op-ribbon")?.getBoundingClientRect().height ?? 0 };
    });
    expect(m.spacing, `bar ${String(bar)}: strings at least 20 px apart`).toBeGreaterThanOrEqual(19.9);
    // The compact chrome (DX-01, DX-02) leaves the neck more room than the 26 px it had: no more than the 46 of the shape (J82).
    expect(m.spacing, `bar ${String(bar)}`).toBeLessThanOrEqual(46.1);
    expect(m.controls, `bar ${String(bar)}: the controls end in the window`).toBeLessThanOrEqual(510.5);
    expect(m.tab, `bar ${String(bar)}: the tab keeps its digits and is never squeezed`).toBeGreaterThanOrEqual(155);
    const report = await fitOf(page, PARTS);
    expect(await unmet(page, report), JSON.stringify(report.parts)).toEqual([]);
  }
});

for (const density of DENSITIES)
test(`at 1000x510 ${density}, bars 2 and 6: no two markers' drawn circles (rings included) touch, and no finger badge covers another marker`, async ({ page }) => {
  for (const bar of [2, 6]) {
    await openPlay(page, 1000, 510, bar, density);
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
