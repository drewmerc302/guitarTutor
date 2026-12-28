import { expect, test, type Locator, type Page } from "@playwright/test";
import type { LoopBars } from "../src/parts";
import type { Pass, RibbonOptions } from "../test/parts/support/mount";
import { leastTarget } from "./support/layout";

/**
 * The shared parts (src/parts and the form pieces of src/design) in a real
 * browser: a committed screenshot of each, what the pointer and the keyboard do
 * to them, and the frame rate of a neck and a ribbon playing together. The
 * baselines are macOS headless Chromium, like those of neck.spec.ts.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const BAR = 3840;

type Mounts = typeof import("../test/parts/support/mount");

/** Calls one of the page-side functions; the dev server may reload the page once while it finds dependencies, so retry then. */
async function call<K extends keyof Mounts & string>(page: Page, name: K, ...args: Parameters<Mounts[K]>): Promise<Awaited<ReturnType<Mounts[K]>>> {
  const expression = `import("/test/parts/support/mount.tsx").then((m) => m.${name}(${args.map((a) => JSON.stringify(a) ?? "undefined").join(", ")}))`;
  for (let attempt = 1; ; attempt++) {
    try {
      if (page.url() === "about:blank") await page.goto("/#/harness");
      const result = await page.evaluate<Awaited<ReturnType<Mounts[K]>>>(expression);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return result;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

const ribbon = (page: Page): Locator => page.locator(".op-ribbon");
const box = async (at: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await at.boundingBox();
  if (b === null) throw new Error("not drawn");
  return b;
};

test.describe("tab ribbon", () => {
  const draw = (page: Page, options: RibbonOptions): Promise<void> => call(page, "mountRibbon", options);
  const LOOP: LoopBars = { fromBar: 2, toBar: 2 };
  /** Where a fret number is on the page. */
  const fret = (page: Page, bar: number, n: number): Promise<{ x: number; y: number; width: number; height: number }> =>
    box(page.locator(`[data-bar="${bar}"] [data-part="fret"]`).nth(n));
  const middle = (b: { x: number; width: number }): number => b.x + b.width / 2;

  test("bends, slides, vibrato and a loop", async ({ page }) => {
    await draw(page, { tick: 2880, loop: LOOP });
    await expect(ribbon(page)).toHaveScreenshot("ribbon.png", SNAPSHOT);
  });

  test("palm muting, dead and ghost notes, a harmonic, taps, let ring", async ({ page }) => {
    await draw(page, { from: 1, bars: 4, tick: 2 * BAR + 1920 });
    await expect(ribbon(page)).toHaveScreenshot("ribbon-more.png", SNAPSHOT);
  });

  test("one bar for Stage", async ({ page }) => {
    await draw(page, { from: 3, bars: 4, tick: 5 * BAR + 480, form: "compact" });
    await expect(ribbon(page)).toHaveScreenshot("ribbon-compact.png", SNAPSHOT);
  });

  test("a still preview", async ({ page }) => {
    await draw(page, { from: 0, bars: 2, form: "still", width: 760 });
    await expect(ribbon(page)).toHaveScreenshot("ribbon-still.png", SNAPSHOT);
    await expect(page.getByRole("slider")).toHaveCount(0);
  });

  test("the page moves under a playhead that stands still", async ({ page }) => {
    const seen: { head: number; note: number }[] = [];
    for (const tick of [1920, 2400, 2880]) {
      await draw(page, { tick, reducedMotion: false });
      seen.push({ head: middle(await box(page.locator('[data-part="playhead"]'))), note: middle(await fret(page, 1, 0)) });
    }
    expect(new Set(seen.map((s) => Math.round(s.head))).size).toBe(1);
    // Half a beat is 480 ticks: 73.75 px at two bars across 1180.
    expect((seen[0]?.note ?? 0) - (seen[1]?.note ?? 0)).toBeCloseTo(73.75, 0);
    expect((seen[1]?.note ?? 0) - (seen[2]?.note ?? 0)).toBeCloseTo(73.75, 0);
  });

  test("a note is under the playhead when it sounds, and a new window does not move the page", async ({ page }) => {
    await draw(page, { from: 0, tick: BAR });
    const head = middle(await box(page.locator('[data-part="playhead"]')));
    const before = await fret(page, 1, 0);
    expect(middle(before)).toBeCloseTo(head, 0);
    await draw(page, { from: 1, tick: BAR });
    expect((await fret(page, 1, 0)).x).toBeCloseTo(before.x, 0);
  });

  test("with reduced motion the page turns bar by bar and the playhead crosses it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const state = async (tick: number): Promise<{ head: number; note: number }> => {
      await draw(page, { tick });
      return { head: middle(await box(page.locator('[data-part="playhead"]'))), note: middle(await fret(page, 1, 0)) };
    };
    const [start, late, next] = [await state(BAR), await state(2 * BAR - 60), await state(2 * BAR)];
    expect(late.note).toBe(start.note);
    expect(late.head).toBeGreaterThan(start.head + 500);
    expect(next.head).toBeCloseTo(start.head, 0);
    expect(start.note - next.note).toBeCloseTo(590, 0);
  });

  test("a tap plays from the note under it", async ({ page }) => {
    await draw(page, { tick: 0 });
    const note = await fret(page, 1, 1);
    await page.mouse.click(middle(note) + 4, note.y + 60);
    expect((await call(page, "reports")).seeks).toEqual([BAR + 480]);
    expect((await call(page, "reports")).loops).toEqual([]);
  });

  test("dragging over the tab loops nothing, with or without a loop: only the two ends make or change one", async ({ page }) => {
    await draw(page, { tick: 0 });
    const [a, b] = [await fret(page, 1, 0), await fret(page, 1, 2)];
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      await page.mouse.move(middle(from), 100);
      await page.mouse.down();
      await page.mouse.move(middle(to), 110, { steps: 5 });
      await page.mouse.up();
    }
    await expect(page.locator('[data-part="loop"]')).toHaveCount(0);
    await draw(page, { tick: 0, loop: LOOP });
    const inside = await fret(page, 1, 1);
    await page.mouse.move(middle(inside), 100);
    await page.mouse.down();
    await page.mouse.move(middle(inside) + 300, 110, { steps: 5 });
    await page.mouse.up();
    const { loops, seeks } = await call(page, "reports");
    expect(loops).toEqual([]);
    expect(seeks).toEqual([]);
  });

  test("the two ends are 48 px targets that are dragged to bar lines, and snap to them", async ({ page }) => {
    await draw(page, { tick: 1920, loop: LOOP });
    const end = page.getByRole("slider", { name: "Loop end" });
    const b = await box(end);
    expect(b.width).toBeGreaterThanOrEqual(48);
    expect(b.height).toBeGreaterThanOrEqual(48);
    // A bar is about 590 px across: a drag of a bar and a bit stops on the line of the next bar, not between.
    await page.mouse.move(b.x + 30, b.y + 12);
    await page.mouse.down();
    await page.mouse.move(b.x + 30 + 640, b.y + 12, { steps: 6 });
    // The loop is drawn as it will be while the end is held: two whole bars, on the lines, not as far as the pointer is.
    expect((await box(page.locator('[data-part="loop"]'))).width).toBeCloseTo(1180, -1);
    await page.mouse.up();
    expect((await call(page, "reports")).loops).toEqual([[2, 3]]);
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 3");
  });

  test("the ends never pass each other: the start dragged past the end stops at the end's own bar", async ({ page }) => {
    await draw(page, { tick: 1920, loop: LOOP });
    const start = page.getByRole("slider", { name: "Loop start" });
    const b = await box(start);
    await page.mouse.move(b.x + 30, b.y + 12);
    await page.mouse.down();
    await page.mouse.move(b.x + 30 + 1000, b.y + 12, { steps: 8 });
    await page.mouse.up();
    for (const [from, to] of (await call(page, "reports")).loops) expect(from).toBeLessThanOrEqual(to);
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 2");
    const end = page.getByRole("slider", { name: "Loop end" });
    const e = await box(end);
    await page.mouse.move(e.x + 30, e.y + 12);
    await page.mouse.down();
    await page.mouse.move(e.x + 30 - 1100, e.y + 12, { steps: 8 });
    await page.mouse.up();
    for (const [from, to] of (await call(page, "reports")).loops) expect(from).toBeLessThanOrEqual(to);
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 2");
  });

  test("nothing fades without a loop", async ({ page }) => {
    await draw(page, { tick: 1920 });
    await expect(page.locator('[data-part="loop-fade"]')).toHaveCount(0);
  });

  test("the rest of the tab fades while a loop is set, before the loop and after it", async ({ page }) => {
    await draw(page, { tick: 1920, loop: LOOP });
    await expect(page.locator('[data-part="loop-fade"]')).toHaveCount(2);
    await expect(page.locator('[data-part="loop-fade"][data-side="before"]')).toHaveCount(1);
    await expect(page.locator('[data-part="loop-fade"][data-side="after"]')).toHaveCount(1);
  });

  test("the loop ends and the position work from the keyboard, and keep their keys to themselves", async ({ page }) => {
    await draw(page, { from: 1, tick: BAR + 960, loop: LOOP });
    await page.evaluate(() => {
      const heard: string[] = [];
      window.addEventListener("keydown", (e) => heard.push(e.key));
      (window as Window & { __keys?: string[] }).__keys = heard;
    });
    const [position, start, end] = ["Position", "Loop start", "Loop end"].map((name) => page.getByRole("slider", { name })) as [Locator, Locator, Locator];
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 2");
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 2");

    await position.focus();
    await expect(position).toHaveAttribute("aria-valuetext", "bar 2");
    await page.keyboard.press("ArrowRight");
    expect((await call(page, "reports")).seeks).toEqual([2 * BAR]);

    await page.keyboard.press("Tab");
    await expect(start).toBeFocused();
    // By whole bars, either way round: left and down go back one bar, right and up go on one.
    await page.keyboard.press("ArrowLeft");
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 1");
    await page.keyboard.press("ArrowRight");
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 2");
    // The start stays at the end's own bar at the furthest.
    await page.keyboard.press("ArrowUp");
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 2");
    await page.keyboard.press("Tab");
    await expect(end).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 3");
    await page.keyboard.press("ArrowLeft");
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 2");
    await page.keyboard.press("ArrowDown");
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 2");
    expect((await call(page, "reports")).loops).toEqual([
      [1, 2],
      [2, 2],
      [2, 3],
      [2, 2],
    ]);
    expect(await page.evaluate(() => (window as Window & { __keys?: string[] }).__keys)).not.toContain("ArrowRight");
  });

  test("a loop end that is off the ribbon waits at its edge", async ({ page }) => {
    await draw(page, { from: 0, bars: 4, tick: 0, loop: { fromBar: 1, toBar: 6 } });
    const end = page.getByRole("slider", { name: "Loop end" });
    await expect(end).toHaveAttribute("aria-valuetext", "end of bar 6");
    const b = await box(end);
    expect(b.x + b.width).toBeLessThanOrEqual(1180);
    // The end out of sight keeps its real place when the other one moves.
    await page.getByRole("slider", { name: "Loop start" }).focus();
    await page.keyboard.press("ArrowRight");
    expect((await call(page, "reports")).loops).toEqual([[2, 6]]);
  });
});

test.describe("tab ribbon, from the accessibility review", () => {
  const FAR: LoopBars = { fromBar: 1, toBar: 1 };
  const reports = (page: Page): Promise<ReturnType<Mounts["reports"]>> => call(page, "reports");

  test("leaves keys pressed with a modifier to the browser and the screen reader", async ({ page }) => {
    await call(page, "mountRibbon", { from: 1, tick: BAR + 960, loop: { fromBar: 2, toBar: 2 } });
    const taken = (name: string, init: Record<string, boolean>): Promise<boolean> =>
      page.getByRole("slider", { name }).evaluate((el, i) => !el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", ...i, bubbles: true, cancelable: true })), init);
    for (const name of ["Position", "Loop end"]) {
      for (const held of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) expect(await taken(name, { [held]: true }), `${name}, ${held}`).toBe(false);
    }
    expect(await reports(page)).toMatchObject({ seeks: [], loops: [] });
    expect(await taken("Position", {})).toBe(true);

    await call(page, "mountPanels");
    const tab = page.getByRole("tab", { name: "Words" });
    for (const held of ["altKey", "ctrlKey", "metaKey"]) {
      expect(await tab.evaluate((el, h) => !el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", [h]: true, bubbles: true, cancelable: true })), held), held).toBe(false);
    }
    await expect(tab).toHaveAttribute("aria-selected", "true");
  });

  test("the position slider goes through the whole piece", async ({ page }) => {
    await call(page, "mountRibbon", { from: 2, tick: 3 * BAR + 960, barCount: 43 });
    const position = page.getByRole("slider", { name: "Position" });
    await expect(position).toHaveAttribute("aria-valuetext", "bar 4 of 43");
    for (const key of ["Home", "End", "PageUp", "PageDown", "ArrowRight", "ArrowLeft"]) await position.press(key);
    const { seeks, seekBars } = await reports(page);
    // Bars 1, 43 and 8 are off the page, and so is bar 1 again, four bars back held at the start.
    expect(seekBars).toEqual([0, 42, 7, 0]);
    expect(seeks).toEqual([4 * BAR, 2 * BAR]);
  });

  test("without a way to ask for other bars the position slider stops at the ends of the page", async ({ page }) => {
    await call(page, "mountRibbon", { from: 1, tick: 2 * BAR });
    const position = page.getByRole("slider", { name: "Position" });
    for (const key of ["Home", "PageUp"]) await position.press(key);
    expect((await reports(page)).seeks).toEqual([BAR, 4 * BAR]);
  });

  test("a loop end keeps the focus when the loop leaves the page", async ({ page }) => {
    await call(page, "mountRibbon", { from: 0, tick: 0, loop: FAR });
    const start = page.getByRole("slider", { name: "Loop start" });
    await start.focus();
    await call(page, "mountRibbon", { from: 3, tick: 4 * BAR, loop: FAR });
    await expect(start).toBeFocused();
    await expect(start).toHaveAttribute("aria-valuetext", "start of bar 1");
    const [a, b] = [await box(start), await box(page.getByRole("slider", { name: "Loop end" }))];
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(b.x, "the two do not cover each other").toBeGreaterThanOrEqual(a.x + a.width);
  });

  test("the focus ring of every handle is inside the ribbon", async ({ page }) => {
    await call(page, "mountRibbon", { from: 0, bars: 4, tick: 0, loop: { fromBar: 1, toBar: 6 } });
    const edge = await box(ribbon(page));
    for (const name of ["Position", "Loop start", "Loop end"]) {
      const slider = page.getByRole("slider", { name });
      await slider.press("Shift");
      const ring = await slider.evaluate((el) => {
        for (const e of [el, ...el.querySelectorAll("*")]) {
          const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(e);
          if (outlineStyle === "none" || parseFloat(outlineWidth) === 0) continue;
          const out = parseFloat(outlineWidth) + parseFloat(outlineOffset);
          const b = e.getBoundingClientRect();
          return { left: b.left - out, top: b.top - out, right: b.right + out, bottom: b.bottom + out };
        }
        return null;
      });
      if (ring === null) throw new Error(`${name} has no focus ring`);
      expect(ring.top, name).toBeGreaterThanOrEqual(edge.y);
      expect(ring.left, name).toBeGreaterThanOrEqual(edge.x);
      expect(ring.right, name).toBeLessThanOrEqual(edge.x + edge.width);
      expect(ring.bottom, name).toBeLessThanOrEqual(edge.y + edge.height);
    }
  });

  test("while paused nothing under a reader's cursor changes, and a new window keeps the notes both have", async ({ page }) => {
    const at = { from: 0, tick: BAR + 960 };
    await call(page, "mountRibbon", at);
    const changes = await page.evaluateHandle(() => {
      const seen: string[] = [];
      const note = document.querySelector('[data-bar="1"] [data-part="fret"]') as Element & { mark?: string };
      note.mark = "kept";
      new MutationObserver((list) => list.forEach((m) => seen.push(m.attributeName ?? m.type))).observe(document.querySelector(".op-ribbon-print") as Element, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      return seen;
    });
    await call(page, "mountRibbon", at);
    expect(await changes.jsonValue()).toEqual([]);
    await call(page, "mountRibbon", { from: 1, tick: 2 * BAR });
    expect(await page.locator('[data-bar="1"] [data-part="fret"]').first().evaluate((e: Element & { mark?: string }) => e.mark)).toBe("kept");
  });
});

test("chord diagrams, small and large, with a barre", async ({ page }) => {
  await call(page, "mountChords");
  await expect(page.locator(".op")).toHaveScreenshot("chords.png", SNAPSHOT);
});

test("the strum grid", async ({ page }) => {
  await call(page, "mountStrum", 960);
  await expect(page.locator(".op")).toHaveScreenshot("strum.png", SNAPSHOT);
  await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
});

test("now and next, the name at 56 px or more", async ({ page }) => {
  await call(page, "mountNowNext", 1.5);
  await expect(page.locator(".op")).toHaveScreenshot("now-next.png", SNAPSHOT);
  const sizes = await page.locator(".op-card-name").evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
  expect(sizes).toHaveLength(2);
  for (const px of sizes) expect(px).toBeGreaterThanOrEqual(56);
});

test("the finger legend", async ({ page }) => {
  await call(page, "mountLegend");
  await expect(page.locator(".op")).toHaveScreenshot("legend.png", SNAPSHOT);
});

test.describe("toast", () => {
  test("shows large at the top, centred across the window, lets taps through, says each message once and goes by itself", async ({ page }) => {
    await call(page, "mountToast", null, 700);
    await page.evaluate(() => {
      const log: string[] = [];
      const status = document.querySelector('[role="status"]') as HTMLElement;
      new MutationObserver((list) => {
        for (const m of list) for (const n of m.addedNodes) log.push(n.textContent ?? "");
      }).observe(status, { subtree: true, childList: true, characterData: true });
      (window as Window & { __said?: string[] }).__said = log;
    });
    const said = (): Promise<string[] | undefined> => page.evaluate(() => (window as Window & { __said?: string[] }).__said);
    await call(page, "mountToast", { id: 1, text: "95 bpm" }, 700);
    const toast = page.getByText("95 bpm");
    const b = await box(toast);
    expect(b.x + b.width / 2).toBeCloseTo(590, 0);
    expect(b.y).toBeCloseTo(12, 0);
    expect(await toast.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBe(96);
    expect(await page.evaluate(() => document.elementFromPoint(590, 60)?.textContent)).not.toBe("95 bpm");
    await call(page, "mountToast", { id: 1, text: "95 bpm" }, 700);
    await expect(toast).toHaveCount(0);
    expect(await said()).toEqual(["95 bpm"]);
    await call(page, "mountToast", { id: 2, text: "95 bpm" }, 700);
    await expect(toast).toBeVisible();
    expect(await said()).toEqual(["95 bpm", "95 bpm"]);
  });
});

test.describe("toast size", () => {
  const SIZES = [
    [1180, 820],
    [844, 390],
    [640, 360],
    [390, 844],
    [320, 568],
  ] as const;
  const MESSAGES = ["95 bpm", "Looping bar 12", "Added Minor blues in B"] as const;
  for (const [width, height] of SIZES) {
    for (const text of [100, 200]) {
      test(`at ${String(width)} by ${String(height)} with ${String(text)}% text a message wraps, is not cut off, and a short one is a band at the top`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.addStyleTag({ content: `html { font-size: ${String(text)}%; }` });
        for (const message of MESSAGES) {
          await call(page, "mountToast", { id: message, text: message }, 60000);
          const p = page.locator(".op-toast p");
          await expect(p).toBeVisible();
          const b = await box(p);
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
          expect(await p.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
          expect(b.y).toBeLessThan(height * 0.1);
          // Short: a band that leaves the neck visible.
          if (message === "95 bpm") {
            expect(b.height).toBeLessThanOrEqual(height * 0.25 + 1);
            expect(await p.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(36);
          } else expect(b.height).toBeLessThanOrEqual(height * 0.5);
        }
      });
    }
  }

  test("at 320 by 568 with 200% text a longer message is a band, drawn whole", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await call(page, "mountToast", { id: 1, text: "Looping bar 12" }, 60000);
    await expect(page.locator(".op-toast p")).toBeVisible();
    await expect(page).toHaveScreenshot("toast-320.png", SNAPSHOT);
  });
});

test.describe("toast and sheet", () => {
  const opened = async (page: Page): Promise<Locator> => {
    await call(page, "mountSheet", "side");
    await page.getByRole("button", { name: "Tuning and capo" }).click();
    return page.getByRole("dialog", { name: "Tuning and capo" });
  };

  test("a toast shows over an open sheet, is said there once, and takes neither focus nor clicks", async ({ page }) => {
    const sheet = await opened(page);
    // Outside a modal dialog everything is inert, a live region too: it has to be inside, and waiting there.
    const status = sheet.getByRole("status");
    await expect(status).toHaveCount(1);
    await status.evaluate((el) => {
      const log: string[] = [];
      new MutationObserver((list) => {
        for (const m of list) for (const n of m.addedNodes) log.push(n.textContent ?? "");
      }).observe(el, { subtree: true, childList: true, characterData: true });
      (window as Window & { __said?: string[] }).__said = log;
    });
    const focused = sheet.getByRole("button", { name: "Close" });
    await focused.focus();
    await call(page, "mountSheet", "side", { id: 1, text: "95 bpm" });
    await expect(page.getByText("95 bpm")).toHaveCount(1);
    expect(await status.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    await expect(focused).toBeFocused();
    expect(await page.evaluate(() => document.elementFromPoint(590, 410)?.closest('[role="status"]') ?? null)).toBeNull();
    await focused.click();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => (window as Window & { __said?: string[] }).__said)).toEqual(["95 bpm"]);
  });

  test("a toast that is showing when the sheet closes stays, without being said again", async ({ page }) => {
    await opened(page);
    await call(page, "mountSheet", "side", { id: 1, text: "95 bpm" });
    await page.keyboard.press("Escape");
    const toast = page.getByText("95 bpm");
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute("aria-hidden", "true");
    await expect(toast).toHaveCount(0);
  });

  test("a long message stays longer", async ({ page }) => {
    await call(page, "mountToast", { id: 1, text: "The count-in is on. Say stop to end the loop." });
    await page.waitForTimeout(1900);
    await expect(page.getByText("The count-in is on.")).toBeVisible();
    await expect(page.getByText("The count-in is on.")).toHaveCount(0);
  });
});

/** Records, from now on, every transition and animation that starts: its property or its name. */
async function motions(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as Window & { __moved?: string[] }).__moved = log;
    document.addEventListener("transitionrun", (e) => log.push(e.propertyName), true);
    document.addEventListener("animationstart", (e) => log.push(`${e.animationName}${e.pseudoElement}`), true);
  });
  // Two frames, so that what a change sets off has started.
  return () => page.evaluate(() => new Promise<string[]>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done([...((window as Window & { __moved?: string[] }).__moved ?? [])])))));
}

test.describe("motion of messages and sheets (04 section 7)", () => {
  test("a message unrolls where there was none, in its place, and one that takes its place is cut in", async ({ page }) => {
    await call(page, "mountToast", null, 60000);
    const moved = await motions(page);
    await call(page, "mountToast", { id: 1, text: "95 bpm" }, 60000);
    const toast = page.locator(".op-toast p");
    const first = await box(toast);
    expect(await moved()).toEqual(["--op-rolled"]);
    await expect.poll(() => page.locator(".op-toast").evaluate((el) => getComputedStyle(el).getPropertyValue("--op-rolled"))).toBe("0%");
    expect(await box(toast)).toEqual(first);
    await call(page, "mountToast", { id: 2, text: "96 bpm" }, 60000);
    await expect(toast).toHaveText("96 bpm");
    expect(await moved()).toEqual(["--op-rolled"]);
  });

  for (const from of ["side", "bottom"] as const) {
    test(`a sheet slides in from the ${from} and ends at its edge`, async ({ page }) => {
      await call(page, "mountSheet", from);
      const moved = await motions(page);
      await page.getByRole("button", { name: "Tuning and capo" }).click();
      const sheet = page.getByRole("dialog", { name: "Tuning and capo" });
      await expect(sheet).toBeVisible();
      await expect.poll(moved).toContain("op-sheet-in");
      const size = page.viewportSize() ?? { width: 0, height: 0 };
      await expect
        .poll(async () => {
          const b = await box(sheet);
          return Math.round(from === "side" ? b.x + b.width - size.width : b.y + b.height - size.height);
        })
        .toBe(0);
    });
  }

  test("a press on its way in counts by where the sheet comes to rest", async ({ page }) => {
    const sheet = page.getByRole("dialog", { name: "Tuning and capo" });
    await call(page, "mountSheet", "side");
    // Slowed down, so that both presses surely land while it slides.
    await page.addStyleTag({ content: ".op .op-sheet[open] { animation-duration: 20s !important; }" });
    const opener = page.getByRole("button", { name: "Tuning and capo" });
    await opener.click();
    await page.mouse.click(1000, 600);
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await opener.click();
    await page.mouse.click(200, 400);
    await expect(sheet).toHaveCount(0);
  });

  test("a control pressed while its sheet is on the way in stays under the press", async ({ page }) => {
    await call(page, "mountSheet", "bottom");
    // Held halfway in.
    await page.addStyleTag({ content: ".op .op-sheet[open] { animation: op-sheet-in 20s linear -10s paused !important; }" });
    await page.getByRole("button", { name: "Tuning and capo" }).click();
    const sheet = page.getByRole("dialog", { name: "Tuning and capo" });
    expect(await sheet.evaluate((el) => el.getAnimations().map((a) => a.playState))).toEqual(["paused"]);
    // One press with the mouse itself: `click` tries again where the first missed.
    await sheet.getByRole("button", { name: "Close" }).hover();
    await page.mouse.down();
    await page.mouse.up();
    await expect(sheet).toHaveCount(0);
  });

  test("nothing moves for a player who asks for less motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await call(page, "mountToast", null, 60000);
    const moved = await motions(page);
    await call(page, "mountToast", { id: 1, text: "95 bpm" }, 60000);
    await expect(page.locator(".op-toast p")).toBeVisible();
    await call(page, "mountSheet", "bottom");
    await page.getByRole("button", { name: "Tuning and capo" }).click();
    await expect(page.getByRole("dialog", { name: "Tuning and capo" })).toBeVisible();
    expect(await moved()).toEqual([]);
  });
});

test.describe("sheet", () => {
  const opener = (page: Page): Locator => page.getByRole("button", { name: "Tuning and capo" });
  const dialog = (page: Page): Locator => page.getByRole("dialog", { name: "Tuning and capo" });

  test("from the side", async ({ page }) => {
    await call(page, "mountSheet", "side");
    await opener(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveScreenshot("sheet.png", SNAPSHOT);
  });

  test("keeps the focus inside, closes with Escape and gives the focus back", async ({ page }) => {
    for (const from of ["side", "bottom"] as const) {
      await call(page, "mountSheet", from);
      await opener(page).focus();
      await page.keyboard.press("Enter");
      await expect(dialog(page)).toBeVisible();
      for (let i = 0; i < 8; i++) {
        expect(await dialog(page).evaluate((d) => d.contains(document.activeElement)), `after ${i} tabs`).toBe(true);
        await page.keyboard.press(i < 5 ? "Tab" : "Shift+Tab");
      }
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    }
  });

  test("closes with its button and with a press beside it", async ({ page }) => {
    await call(page, "mountSheet", "side");
    await opener(page).click();
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await opener(page).click();
    await page.mouse.click(200, 400);
    await expect(dialog(page)).toHaveCount(0);
    await opener(page).click();
    await page.mouse.click(1000, 600);
    await expect(dialog(page)).toBeVisible();
  });
});

test.describe("form pieces", () => {
  test("all of them", async ({ page }) => {
    await call(page, "mountForms", 560);
    await expect(page.locator(".op")).toHaveScreenshot("forms.png", SNAPSHOT);
  });

  test("have names, notes and targets as tall as the density asks", async ({ page }) => {
    await call(page, "mountForms", 560);
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveAccessibleDescription("Shown in your library");
    const wrong = page.getByRole("textbox", { name: "Notes to show" });
    await expect(wrong).toHaveAttribute("aria-invalid", "true");
    await expect(wrong).toHaveAccessibleDescription("There is no note called rot");
    for (const at of [
      page.getByRole("searchbox", { name: "Search your library" }),
      page.getByRole("button", { name: "Clear" }),
      page.getByRole("combobox", { name: "Tuning" }),
      page.locator("label.op-toggle").first(),
      page.getByRole("slider", { name: "Sound delay" }),
      page.getByRole("textbox", { name: "Sound delay in ms, typed" }),
      page.getByLabel("Choose a song file, or drop it here"),
      page.locator("summary"),
      page.getByRole("tab", { name: "Scale" }),
    ]) {
      // 44 px on touch, 32 px with a mouse (6.1 rule 6, DX-02).
      expect((await box(at)).height).toBeGreaterThanOrEqual((await leastTarget(page)).down);
    }
  });

  test("a range takes a typed value on Enter or on leaving, moved into its range", async ({ page }) => {
    await call(page, "mountForms", 560);
    const typed = page.getByRole("textbox", { name: "Sound delay in ms, typed" });
    await typed.fill("124");
    expect((await call(page, "reports")).numbers).toEqual([]);
    await typed.press("Enter");
    await expect(typed).toHaveValue("120");
    await typed.fill("-900");
    await typed.blur();
    await expect(typed).toHaveValue("-300");
    await expect(typed).toHaveAccessibleDescription("This takes a number from -300 to 300 ms, in steps of 10, so it is now -300.");
    await expect(typed).not.toHaveAttribute("aria-invalid", "true");
    // What is not a number stays to be put right, and the box says what it takes.
    await typed.fill("soon");
    await typed.press("Enter");
    await expect(typed).toHaveValue("soon");
    await expect(typed).toHaveAttribute("aria-invalid", "true");
    await expect(typed).toHaveAccessibleDescription("Type a number from -300 to 300 ms, in steps of 10.");
    expect((await call(page, "reports")).numbers).toEqual([120, -300]);
    const slider = page.getByRole("slider", { name: "Sound delay" });
    await slider.press("ArrowRight");
    await expect(typed).toHaveValue("-290");
    await expect(slider).toHaveAttribute("aria-valuetext", "-290 ms");
    await expect(typed).not.toHaveAttribute("aria-invalid", "true");
    await expect(typed).toHaveAccessibleDescription("");
  });

  test("the file picker takes a chosen file, the same one again, and a dropped one", async ({ page }) => {
    await call(page, "mountForms", 560);
    const file = { name: "blues.gp5", mimeType: "application/octet-stream", buffer: Buffer.from("x") };
    const picker = page.getByLabel("Choose a song file, or drop it here");
    await picker.setInputFiles(file);
    await picker.setInputFiles(file);
    const data = await page.evaluateHandle(() => {
      const d = new DataTransfer();
      d.items.add(new File(["x"], "dropped.gpx"));
      return d;
    });
    const zone = page.locator(".op-file");
    await zone.dispatchEvent("dragover", { dataTransfer: data });
    await expect(zone).toHaveAttribute("data-over", "");
    await zone.dispatchEvent("drop", { dataTransfer: data });
    await expect(zone).not.toHaveAttribute("data-over", "");
    expect((await call(page, "reports")).files).toEqual(["blues.gp5", "blues.gp5", "dropped.gpx"]);
  });

  test("search clears, tabs go by arrow keys, a disclosure opens", async ({ page }) => {
    await call(page, "mountForms", 560);
    await page.getByRole("button", { name: "Clear" }).click();
    const search = page.getByRole("searchbox", { name: "Search your library" });
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();

    await page.getByRole("tab", { name: "Scale" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Chord" })).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Chord" })).toHaveText("Pick a chord.");
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Scale" })).toHaveAttribute("aria-selected", "true");

    await expect(page.getByText("Two guitar tracks, 12 bars.")).toBeHidden();
    await page.getByText("What was found in the file").click();
    await expect(page.getByText("Two guitar tracks, 12 bars.")).toBeVisible();
  });

  test("a panel takes the focus only when nothing in it does", async ({ page }) => {
    await call(page, "mountPanels");
    await page.getByRole("tab", { name: "Words" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("tabpanel")).toBeFocused();
    await page.getByRole("tab", { name: "With a button" }).click();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Inside" })).toBeFocused();
    // Back past the chosen tab there is no other stop in the row.
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("tab", { name: "With a button" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => document.activeElement?.closest(".op-tabs") ?? null)).toBeNull();
  });

  test("fit a narrow panel at twice the text size", async ({ page }) => {
    await call(page, "mountForms", 360);
    const over = await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
      const panel = document.querySelector(".op") as HTMLElement;
      const edge = panel.getBoundingClientRect().right;
      return [...panel.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > edge + 1).map((e) => e.className || e.tagName);
    });
    expect(over).toEqual([]);
  });
});

test.describe("camera", () => {
  type NeckMounts = typeof import("../test/neck/support/mount");
  const FROM = { loFret: 7, hiFret: 16 };
  const TO = { loFret: 9, hiFret: 18 };
  type Drawn = Record<"fret9" | "fret12" | "note" | "number12", number>;
  /** Draws a bend at fret 9 at a moment of the move and says where its things are. */
  const at = async (page: Page, nowMs: number, viewport: typeof FROM, more: { cut?: number; reducedMotion?: boolean } = {}): Promise<Drawn> => {
    const mounts = "/test/neck/support/mount.tsx";
    await page.evaluate(
      async ({ path, options }) => {
        const m = (await import(path)) as NeckMounts;
        await m.mountNeck("bend-full@2400", options);
      },
      { path: mounts, options: { nowMs, viewport, ...more } },
    );
    return page.evaluate(() => {
      const middle = (e: Element | null | undefined): number => {
        const b = e?.getBoundingClientRect();
        return b === undefined ? Number.NaN : b.x + b.width / 2;
      };
      const wire = (fret: number): Element | null => document.querySelector(`[data-fret-wire="${fret}"]`);
      const numbers = [...document.querySelectorAll('[data-part="fret-number"]')];
      return { fret9: middle(wire(9)), fret12: middle(wire(12)), note: middle(document.querySelector('[data-part="pulse"]')), number12: middle(numbers.find((n) => n.textContent === "12")) };
    });
  };

  test("a new window slides in over 400 ms, everything together", async ({ page }) => {
    await call(page, "reports");
    const start = await at(page, 1000, FROM);
    await at(page, 1016, TO);
    const half = await at(page, 1216, TO);
    const end = await at(page, 1416, TO);
    const late = await at(page, 3000, TO);
    for (const part of ["fret9", "fret12", "note", "number12"] as const) {
      expect(half[part], part).toBeLessThan(start[part] - 20);
      expect(half[part], part).toBeGreaterThan(end[part] + 20);
      expect(end[part], part).toBe(late[part]);
    }
    // The number keeps its place between its own two wires, and so does everything else.
    expect(half.number12).toBeLessThan(half.fret12);
    expect(half.note).toBeLessThan(half.fret12);
  });

  test("a seek and reduced motion go there at once", async ({ page }) => {
    await call(page, "reports");
    await at(page, 0, FROM, { cut: 0 });
    await at(page, 1000, TO, { cut: 0 });
    const rest = await at(page, 2000, TO, { cut: 0 });
    await at(page, 2016, FROM, { cut: 1 });
    expect(await at(page, 2032, TO, { cut: 2 })).toEqual(rest);
    await at(page, 4000, FROM, { cut: 3 });
    expect(await at(page, 4016, TO, { cut: 3, reducedMotion: true })).toEqual(rest);
  });
});

test.describe("frame rate", { tag: "@slow" }, () => {
  test.describe.configure({ timeout: 60_000 });
  const measure = async (page: Page, moveCamera: boolean): Promise<Pass> => {
    const pass = await call(page, "play", 4000, moveCamera);
    test.info().annotations.push({ type: "pass", description: JSON.stringify(pass) });
    console.log(`neck and ribbon${moveCamera ? ", camera moving" : ""}: ${JSON.stringify(pass)}`);
    return pass;
  };

  test("neck and ribbon together hold 60 frames a second", async ({ page }) => {
    const pass = await measure(page, false);
    expect(pass.fps).toBeGreaterThan(58);
    // Two thirds of a frame's time, so the rest of the page has some left.
    expect(pass.draw95).toBeLessThan(11);
    expect(pass.repaints, "the page is moved, not drawn again").toBe(0);
  });

  test("so does a camera move", async ({ page }) => {
    const pass = await measure(page, true);
    expect(pass.movingFrames).toBeGreaterThan(30);
    expect(pass.movingFps).toBeGreaterThan(58);
    expect(pass.draw95).toBeLessThan(11);
  });
});

test.describe("tab ribbon, the loop ends for the keyboard and for the eye", () => {
  const draw = (page: Page, options: RibbonOptions): Promise<void> => call(page, "mountRibbon", options);

  test("Home, End, PageUp and PageDown move an end: to its limits, and by four bars", async ({ page }) => {
    await draw(page, { tick: 0, loop: { fromBar: 5, toBar: 6 }, barCount: 12 });
    const start = page.getByRole("slider", { name: "Loop start" });
    const end = page.getByRole("slider", { name: "Loop end" });
    await start.focus();
    await page.keyboard.press("PageDown");
    await expect(start).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("End");
    await expect(start).toHaveAttribute("aria-valuenow", "6");
    await page.keyboard.press("Home");
    await expect(start).toHaveAttribute("aria-valuenow", "1");
    await end.focus();
    await page.keyboard.press("Home");
    await expect(end).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("PageUp");
    await expect(end).toHaveAttribute("aria-valuenow", "5");
    await page.keyboard.press("End");
    await expect(end).toHaveAttribute("aria-valuenow", "12");
    await page.keyboard.press("PageDown");
    await expect(end).toHaveAttribute("aria-valuenow", "8");
  });

  test("on a loop of one narrow bar the two ends do not cover each other", async ({ page }) => {
    // 16 bars across 400 px: a bar is 25 px, narrower than one end.
    await draw(page, { from: 0, bars: 4, tick: 0, width: 400, ticksInView: 16 * BAR, loop: { fromBar: 2, toBar: 2 } });
    const start = await box(page.getByRole("slider", { name: "Loop start" }));
    const end = await box(page.getByRole("slider", { name: "Loop end" }));
    expect(end.x).toBeGreaterThanOrEqual(start.x + start.width - 0.5);
  });

  test("outside the loop the tab is veiled, but its numbers keep 4.5 to 1 against the paper", async ({ page }) => {
    await draw(page, { tick: 1920, loop: { fromBar: 2, toBar: 2 } });
    const ratio = await page.evaluate(() => {
      const panel = document.querySelector(".op") as HTMLElement;
      const style = getComputedStyle(panel);
      const read = (name: string): [number, number, number] => {
        const probe = document.createElement("i");
        probe.style.color = style.getPropertyValue(name);
        panel.append(probe);
        const m = /(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/.exec(getComputedStyle(probe).color);
        probe.remove();
        return [Number(m?.[1]), Number(m?.[2]), Number(m?.[3])];
      };
      const [ink, paper] = [read("--op-ink"), read("--op-paper")];
      const fade = document.querySelector('[data-part="loop-fade"]') as HTMLElement;
      const veil = Number(getComputedStyle(fade).opacity);
      const lum = (c: number[]): number => {
        const [r = 0, g = 0, b = 0] = c.map((v) => {
          const x = v / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      // Ink under a veil of paper at this opacity.
      const seen = ink.map((v, i) => v * (1 - veil) + (paper[i] ?? 0) * veil);
      const [a, b] = [lum(seen), lum(paper)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
