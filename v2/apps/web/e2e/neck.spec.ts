import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { MountOptions, Mounted } from "../test/neck/support/mount";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";

/**
 * The themed neck (WP-51): committed screenshots of chosen golden frames, and
 * the "Neck style" switch in the harness. The baselines are macOS headless
 * Chromium, like those of reference.spec.ts; the fonts are bundled, so only
 * anti-aliasing can differ elsewhere.
 */
test.use({ viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 });

const NECK = 'svg[data-neck="overprint"]';
const WIREFRAME = 'svg[data-reference="neck"]';
const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

/** Mounts a golden frame; the dev server may reload the page once while it finds dependencies, so retry then. */
async function mount(page: Page, name: string, opts: MountOptions = {}): Promise<Mounted> {
  const expression = `import("/test/neck/support/mount.tsx").then((m) => m.mountNeck(${JSON.stringify(name)}, ${JSON.stringify(opts)}))`;
  for (let attempt = 1; ; attempt++) {
    try {
      const mounted = await page.evaluate<Mounted>(expression);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return mounted;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

const SHOTS: [file: string, golden: string, opts?: MountOptions][] = [
  ["bend-full-before", "bend-full@1440"],
  ["bend-full-rising", "bend-full@2400"],
  ["bend-full-held", "bend-full@3360"],
  ["prebend", "prebend-release@480"],
  ["vibrato", "vibrato@2400"],
  ["slide", "slide-legato@420"],
  ["hammer", "hammer-pull@720"],
  ["double-stop-bend", "double-stop-bend@2400"],
  ["unison-bend", "unison-bend@1440"],
  ["capo-open-strings", "drop-d-capo2@4800", { viewport: { loFret: 0, hiFret: 7 } }],
  ["position-change", "blues-12bar-bm@15840"],
  ["seven-string", "seven-string@2640"],
  ["natural-harmonic", "natural-harmonic@480"],
  ["vertical-left-handed", "bend-full@3360", { orientation: "vertical", handedness: "left", length: 900 }],
  ["reduced-motion-bend", "bend-full@3360", { reducedMotion: true }],
  ["explore", "hammer-pull@240", { mode: "explore", colorBy: "role" }],
];

test.describe("golden frames", () => {
  for (const [file, golden, opts] of SHOTS) {
    test(file, async ({ page }) => {
      await page.goto("/#/harness");
      await mount(page, golden, opts);
      await expect(page.locator(NECK)).toHaveScreenshot(`${file}.png`, SNAPSHOT);
    });
  }
});

test.describe("drawing", () => {
  test("a bend's amount, as really set, touches no marker", async ({ page }) => {
    await page.goto("/#/harness");
    for (const golden of ["bend-full@2400", "bend-full@3360", "bend-half@1200", "double-stop-bend@2400", "bend-release-pull@1600", "blues-12bar-bm@15840"]) {
      for (const [orientation, viewport] of [
        ["horizontal", undefined],
        ["vertical", undefined],
        ["horizontal", { loFret: 0, hiFret: 24 }],
        ["vertical", { loFret: 0, hiFret: 24 }],
      ] as const) {
        await mount(page, golden, { orientation, length: orientation === "vertical" ? 900 : 1180, ...(viewport === undefined ? {} : { viewport }) });
        const overlaps = await page.evaluate((selector) => {
          const svg = document.querySelector(selector) as SVGSVGElement;
          const discs = [...svg.querySelectorAll('[data-marker] [data-part="disc"]')].map((d) => d.getBoundingClientRect());
          const out: string[] = [];
          for (const text of svg.querySelectorAll<SVGTextElement>('[data-part="bend-amount"]')) {
            // The line box is taller than the capitals: keep the middle 0.8 em.
            const box = text.getBoundingClientRect();
            const px = Number(text.getAttribute("font-size"));
            const middle = (box.top + box.bottom) / 2;
            const t = { left: box.left, right: box.right, top: middle - 0.4 * px, bottom: middle + 0.4 * px };
            discs.forEach((d, i) => {
              const cx = (d.left + d.right) / 2;
              const cy = (d.top + d.bottom) / 2;
              const dx = Math.max(t.left - cx, 0, cx - t.right);
              const dy = Math.max(t.top - cy, 0, cy - t.bottom);
              if (Math.hypot(dx, dy) < d.width / 2) out.push(`${text.textContent} over disc ${i}`);
            });
          }
          const sizes = [...svg.querySelectorAll('[data-part="bend-amount"]')].map((t) => Number(t.getAttribute("font-size")));
          return { amounts: sizes.length, smallest: Math.min(...sizes), out };
        }, NECK);
        expect(overlaps.amounts, golden).toBeGreaterThan(0);
        const where = `${golden} ${orientation}${viewport === undefined ? "" : ", whole neck"}`;
        expect(overlaps.smallest, where).toBeGreaterThanOrEqual(24);
        expect(overlaps.out, where).toEqual([]);
      }
    }
  });

  test("follows the browser's reduced-motion setting", async ({ page }) => {
    await page.goto("/#/harness");
    const moved = async (): Promise<boolean> => {
      const { markers } = await mount(page, "bend-full@3360");
      const rest = markers.find((m) => m.kind === "active")?.rest.y ?? Number.NaN;
      const drawn = await page.evaluate((s) => {
        const y = (kind: string): number => Number(document.querySelector(`${s} [data-kind="${kind}"]`)?.getAttribute("data-cy"));
        return y("active") - y("bend-origin");
      }, NECK);
      expect(Number.isFinite(rest)).toBe(true);
      return drawn !== 0;
    };
    expect(await moved()).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await moved()).toBe(false);
  });

  test("the link cue lasts 120 ms and the pulse ends with it", async ({ page }) => {
    await page.goto("/#/harness");
    const state = async (nowMs: number): Promise<{ cues: number; pulse: string | null }> => {
      await mount(page, "hammer-pull@720", { nowMs });
      return page.evaluate(
        (s) => ({
          cues: document.querySelectorAll(`${s} [data-via]`).length,
          pulse: document.querySelector(`${s} [data-kind="active"] [data-part="pulse"]`)?.getAttribute("transform") ?? null,
        }),
        NECK,
      );
    };
    expect(await state(1000)).toEqual({ cues: 1, pulse: "scale(1.15)" });
    expect((await state(1119)).cues).toBe(1);
    expect(await state(1120)).toEqual({ cues: 0, pulse: null });
  });
});

test.describe("primitives", () => {
  const mountPrimitives = async (page: Page, width: number): Promise<void> => {
    await page.goto("/#/harness");
    await page.evaluate(`import("/test/design/support/mount.tsx").then((m) => m.mountPrimitives(${width}))`);
  };

  test("a stepper button keeps the focus at its limit and ignores the press", async ({ page }) => {
    await mountPrimitives(page, 400);
    const up = page.getByRole("button", { name: "Increase tempo" });
    await up.focus();
    for (const key of ["Enter", "Space", "Enter"]) await page.keyboard.press(key);
    await expect(up).toHaveAttribute("aria-disabled", "true");
    await expect(up).toBeFocused();
    await expect(page.locator("output")).toHaveText("200");
    expect(await page.evaluate(() => (window as Window & { __steps?: number[] }).__steps)).toEqual([200]);
  });

  test("a choice wraps instead of running out of a narrow panel, at twice the text size too", async ({ page }) => {
    for (const percent of [100, 200]) {
      await mountPrimitives(page, 320);
      const [text, over] = await page.evaluate((p) => {
        document.documentElement.style.fontSize = `${p}%`;
        const panel = document.querySelector(".op") as HTMLElement;
        const span = panel.querySelector(".op-choice-option span") as HTMLElement;
        return [getComputedStyle(span).fontSize, panel.scrollWidth - panel.clientWidth];
      }, percent);
      // Control text is 14 px with a mouse (DX-02), and grows with the reader's text size.
      expect(text).toBe(`${(14 * percent) / 100}px`);
      expect(over).toBeLessThanOrEqual(0);
    }
  });
});

/** Pairs of fret numbers on the app's neck whose boxes, as drawn in the window, overlap; and how many numbers there are. */
async function fretNumberClashes(page: Page): Promise<{ count: number; clashes: string[] }> {
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('svg[data-neck="overprint"] [data-part="fret-number"]')]
      .filter((t) => t.checkVisibility())
      .map((t) => ({ n: t.textContent ?? "", r: t.getBoundingClientRect() }))
      .filter((b) => b.r.width > 0);
    const clashes: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]?.r as DOMRect;
        const b = boxes[j]?.r as DOMRect;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) clashes.push(`${boxes[i]?.n ?? ""} and ${boxes[j]?.n ?? ""}`);
      }
    return { count: boxes.length, clashes };
  });
}

test.describe("fret numbers never collide (DX-07)", () => {
  for (const [width, height] of [
    [3840, 1460],
    [1920, 1460],
    [1000, 510],
  ] as const) {
    test(`${String(width)}x${String(height)}: Explore with the whole neck, and Play`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await openApp(page, { hash: "#/explore" });
      await withSession(page, (s) => s.explore.commands.setPositionSystem("whole"));
      await page.waitForTimeout(250);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const explore = await fretNumberClashes(page);
      expect(explore.count, "Explore numbers its frets").toBeGreaterThan(0);
      expect(explore.clashes, "Explore, the whole neck").toEqual([]);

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
      await withSession(page, (s) => s.play.commands.seekBar(6));
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(500);
      const play = await fretNumberClashes(page);
      expect(play.count, "Play numbers its frets").toBeGreaterThan(0);
      expect(play.clashes, "Play").toEqual([]);
    });
  }
});

/** The board as drawn: the whole length of the drawing over the outer edges of the strings' lanes (the spacing times the strings), and the spacing in pixels of a window at the UI scale 1. */
async function boardOf(page: Page, scope: string): Promise<{ ratio: number; spacing: number; length: number }> {
  return page.evaluate((scope) => {
    const svg = document.querySelector(`${scope} svg[data-neck]`);
    if (svg === null) throw new Error(`no neck in ${scope}`);
    const ys = [...svg.querySelectorAll("[data-string-line]")].map((l) => {
      const r = l.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    const s = Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1;
    const spacing = (Math.max(...ys) - Math.min(...ys)) / (ys.length - 1);
    const length = svg.getBoundingClientRect().width;
    return { ratio: length / (spacing * ys.length), spacing: spacing / s, length };
  }, scope);
}

test.describe("the neck is a board at least 4 to 1 for any number of frets, the strings at most 46 x S apart (J82)", () => {
  for (const [width, height] of [
    [1194, 690],
    [1440, 900],
    [1920, 1460],
    [3840, 1460],
  ] as const) {
    test(`${String(width)}x${String(height)}: Explore as it opens, the whole neck, and Play`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await openApp(page, { hash: "#/explore" });
      await page.waitForTimeout(250);
      const shapes: [string, { ratio: number; spacing: number; length: number }][] = [["Explore", await boardOf(page, ".explore-neck")]];
      await withSession(page, (s) => s.explore.commands.setPositionSystem("whole"));
      await page.waitForTimeout(250);
      shapes.push(["Explore, the whole neck", await boardOf(page, ".explore-neck")]);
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
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(500);
      shapes.push(["Play", await boardOf(page, "main")]);
      for (const [name, shape] of shapes) {
        const label = `${name}: ${JSON.stringify(shape)}`;
        expect(shape.spacing, label).toBeLessThanOrEqual(46 + 0.5);
        // Where the markers need the strings further apart than 4 to 1 allows, their least spacing wins (CX-03: 26, 20 on a short window).
        if (shape.spacing > 26.5) expect(shape.ratio, label).toBeGreaterThanOrEqual(4 - 0.02);
        // And no thinner than that where Explore has the room (the rule per fret made a whole neck 9 to 1): the board is 4 to 1, or the strings are at their 46, or at the least a marker needs.
        if (name !== "Play") expect(shape.ratio <= 4.06 || shape.spacing >= 45.5 || shape.spacing <= 26.5, label).toBe(true);
      }
    });
  }
});

const fixtureFile = (name: string): { name: string; mimeType: string; buffer: Buffer } => ({
  name: `${name}.atex`,
  mimeType: "text/plain",
  buffer: readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url))),
});

type HookWindow = Window & { __gtHarness?: { runtime(): { seek(t: { kind: "tick"; tick: number }): void } | undefined } };

test.describe("harness", () => {
  test.describe.configure({ timeout: 90_000 });

  const open = async (page: Page, hash = "#/harness"): Promise<void> => {
    await page.goto(`/${hash}`);
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("bend-full"));
    await page.getByTestId("import-report").waitFor();
    await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();
  };
  const style = (page: Page) => page.getByRole("group", { name: "Neck style", exact: true });

  test("switching to overprint and playing bends the marker and its string together", async ({ page }) => {
    const outside: string[] = [];
    page.on("request", (r) => {
      const host = new URL(r.url()).hostname;
      if (/^https?:/.test(r.url()) && host !== "localhost") outside.push(r.url());
    });
    await open(page);
    await expect(style(page).getByLabel("wireframe")).toBeChecked();
    await expect(page.locator(WIREFRAME)).toBeVisible();
    await expect(page.locator(NECK)).toHaveCount(0);

    await style(page).getByLabel("overprint").check();
    await expect(page.locator(NECK)).toBeVisible();
    await expect(page.locator(WIREFRAME)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "B minor pentatonic, box 1 (E shape)" })).toBeVisible();
    expect((await page.locator(NECK).boundingBox())?.width ?? 0).toBeGreaterThan(1000);

    await page.evaluate(() => (window as HookWindow).__gtHarness?.runtime()?.seek({ kind: "tick", tick: 1900 }));
    // Watch every frame of the bend from inside the page: where the marker and the string's bent point are,
    // and whether anything in the context layer changes.
    await page.evaluate((selector) => {
      const svg = document.querySelector(selector) as SVGSVGElement;
      const log: { cy: number; onString: boolean }[] = [];
      let contextChanges = 0;
      let renamed = 0;
      new MutationObserver((list) => {
        for (const m of list) if (m.target === svg && m.attributeName === "aria-label") renamed++;
        for (const m of list) if ((m.target as Element).closest?.('[data-kind="context"]') != null) contextChanges++;
      }).observe(svg, { subtree: true, attributes: true, childList: true, characterData: true });
      const tick = (): void => {
        const active = svg.querySelector('[data-kind="active"][data-string="3"][data-fret="9"]');
        if (active !== null) {
          const [cx, cy] = [active.getAttribute("data-cx"), active.getAttribute("data-cy")];
          const points = svg.querySelector('[data-string-line="3"]')?.getAttribute("points") ?? "";
          const straight = points.split(" ").every((p) => p.split(",")[1] === cy);
          log.push({ cy: Number(cy), onString: straight || points.includes(`${cx},${cy}`) });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      (window as unknown as { __bend: () => unknown }).__bend = () => ({ log, contextChanges, renamed });
    }, NECK);
    await page.getByRole("button", { name: "Play" }).click();
    const read = (): Promise<{ log: { cy: number; onString: boolean }[]; contextChanges: number; renamed: number }> =>
      page.evaluate(() => (window as unknown as { __bend: () => never }).__bend());
    const travel = async (): Promise<number> => {
      const ys = (await read()).log.map((l) => l.cy);
      return ys.length === 0 ? 0 : Math.max(...ys) - Math.min(...ys);
    };
    await expect.poll(travel, { timeout: 15_000 }).toBeGreaterThan(55);
    const { log, contextChanges, renamed } = await read();
    expect(new Set(log.map((l) => l.cy)).size, "it travels, it does not jump").toBeGreaterThan(5);
    expect(log.every((l) => l.onString)).toBe(true);
    // Only the discs the bend covers and uncovers change (their labels), a handful at note boundaries; not every frame.
    expect(contextChanges).toBeLessThan(12);
    expect(renamed, "the neck keeps its name while pattern and frets hold").toBe(0);
    // Every face loads from the bundle (the panel itself only uses the display face).
    const missing = await page.evaluate(async () => {
      const faces = ["800 24px 'Big Shoulders Display Variable'", "400 18px 'Zilla Slab'", "600 18px 'Zilla Slab'"];
      const loaded = await Promise.all(faces.map((f) => document.fonts.load(f, "#b0123456789")));
      return faces.filter((_, i) => loaded[i]?.length === 0);
    });
    expect(missing).toEqual([]);
    expect(outside, "nothing is fetched from another host").toEqual([]);
  });

  test("the neck is a tab stop only while it scrolls, and there the arrow keys scroll instead of stepping", async ({ page }) => {
    await open(page, "#/harness?neck=overprint");
    const region = page.getByRole("region", { name: "Fretboard, scrollable", exact: true });
    const panel = page.locator(NECK).locator("xpath=..");
    await expect(page.locator(NECK)).toHaveAttribute("aria-label", "B minor pentatonic, box 1 (E shape), frets 4 to 13");
    await expect(region).toHaveCount(0);
    expect(await panel.getAttribute("tabindex")).toBeNull();

    await page.getByRole("group", { name: "Camera", exact: true }).getByLabel("full").check();
    await expect(region).toHaveAttribute("tabindex", "0");
    await page.getByLabel("Step mode").check();
    const tick = page.locator('[data-readout="tick"]');
    const before = await tick.textContent();

    await page.getByTestId("player").focus();
    await page.keyboard.press("Tab");
    await expect(region).toBeFocused();
    expect(await region.evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth])).toEqual(["solid", "3px"]);
    const left = (): Promise<number> => region.evaluate((e) => e.scrollLeft);
    expect(await left()).toBe(0);
    await page.keyboard.press("ArrowRight");
    await expect.poll(left).toBeGreaterThan(0);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(left).toBe(0);
    await expect(tick).toHaveText(before ?? "");

    await page.getByTestId("player").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tick).not.toHaveText(before ?? "");
    expect(await left()).toBe(0);
  });

  test("the choice of neck lives in the address", async ({ page }) => {
    await open(page, "#/harness?neck=overprint");
    await expect(style(page).getByLabel("overprint")).toBeChecked();
    await expect(page.locator(NECK)).toBeVisible();
    await style(page).getByLabel("wireframe").check();
    await expect(page.locator(WIREFRAME)).toBeVisible();
    expect(new URL(page.url()).hash).toBe("#/harness");
    await style(page).getByLabel("overprint").check();
    expect(new URL(page.url()).hash).toBe("#/harness?neck=overprint");
    await page.reload();
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("vibrato"));
    await expect(page.locator(NECK)).toBeVisible();
  });
});

/**
 * Every circle drawn on a string (a disc, its print, its rings, the duration ring of a sounding note and the paper
 * cleared round it) that reaches into one on the next string, by more than half a pixel. A circle is on the string
 * whose line its center is within 3 px of; the inlays, between the strings, are the board's.
 */
async function ringClashes(page: Page): Promise<{ spacing: number; clashes: string[] }> {
  return page.evaluate((selector) => {
    const svg = document.querySelector(selector);
    if (svg === null) throw new Error("no neck");
    const lines = [...svg.querySelectorAll("[data-string-line]")].map((l) => {
      const r = l.getBoundingClientRect();
      return { string: Number(l.getAttribute("data-string-line")), y: r.top + r.height / 2 };
    });
    const ys = lines.map((l) => l.y);
    const spacing = (Math.max(...ys) - Math.min(...ys)) / (ys.length - 1);
    const circles = [...svg.querySelectorAll("circle")]
      .filter((c) => c.getAttribute("data-part") !== "inlay")
      .map((c) => {
        const b = c.getBoundingClientRect();
        const stroke = c.getAttribute("stroke");
        const y = b.top + b.height / 2;
        const near = lines.reduce((a, l) => (Math.abs(l.y - y) < Math.abs(a.y - y) ? l : a));
        const owner = c.closest("[data-marker]")?.getAttribute("data-key") ?? "sounding";
        return {
          x: b.left + b.width / 2,
          y,
          r: b.width / 2 + (stroke === null || stroke === "none" ? 0 : Number(c.getAttribute("stroke-width") ?? 1) / 2),
          string: Math.abs(near.y - y) < 3 ? near.string : null,
          what: `${owner} ${c.getAttribute("data-part") ?? "ring"}`,
        };
      })
      .filter((c) => c.string !== null && c.r > 0);
    const clashes: string[] = [];
    for (const a of circles)
      for (const b of circles) {
        if (a.string === null || b.string !== a.string + 1) continue;
        const over = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
        if (over > 0.5) clashes.push(`${a.what} (string ${a.string}) and ${b.what} (string ${b.string}): ${over.toFixed(1)} px`);
      }
    // A finger badge (its paper edge included) covers no circle of another marker; its own marker's, and a sounding note's rings round the same spot, are its own.
    for (const g of svg.querySelectorAll("[data-marker]")) {
      const finger = g.querySelector('[data-part="finger"]');
      if (finger === null) continue;
      const f = finger.getBoundingClientRect();
      const [left, right, top, bottom] = [f.left - 1, f.right + 1, f.top - 1, f.bottom + 1];
      const key = g.getAttribute("data-key") ?? "";
      // The marker's own center, in the window: its print may slip off it.
      const frame = svg.getBoundingClientRect();
      const scale = frame.width / ((svg as SVGSVGElement).viewBox.baseVal.width || frame.width);
      const [ox, oy] = [frame.left + Number(g.getAttribute("data-cx")) * scale, frame.top + Number(g.getAttribute("data-cy")) * scale];
      for (const c of circles) {
        if (c.what.startsWith(`${key} `) || Math.hypot(c.x - ox, c.y - oy) < 4) continue;
        const over = c.r - Math.hypot(Math.min(Math.max(c.x, left), right) - c.x, Math.min(Math.max(c.y, top), bottom) - c.y);
        if (over > 0.5) clashes.push(`the finger badge of ${key} over ${c.what} (string ${String(c.string)}): ${over.toFixed(1)} px`);
      }
    }
    return { spacing, clashes: [...new Set(clashes)] };
  }, NECK);
}

test.describe("a sounding note's rings reach into nothing on the next string, nor does anything else, and no finger badge covers a marker", () => {
  // Frames without a bend (a bent string goes over to the next one, and its note with it): single notes, a chord let ring, a strum, open strings.
  const FRAMES = ["blues-12bar-bm@30720", "blues-12bar-bm@45000", "blues-12bar-bm@10020", "hammer-pull@720", "eighth-triplets@2400", "dead-note@240", "let-ring@4000", "strum-chord@480", "drop-d-capo2@4800"];
  for (const spacing of [27, 34, 46]) {
    test(`${String(spacing)} px between the strings`, async ({ page }) => {
      await page.goto("/#/harness");
      for (const golden of FRAMES) {
        await mount(page, golden, { height: 6 * spacing + 64 });
        const found = await ringClashes(page);
        expect(found.spacing, golden).toBeCloseTo(spacing, 0);
        expect(found.clashes, golden).toEqual([]);
      }
    });
  }
});
