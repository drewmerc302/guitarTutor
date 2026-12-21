import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { MountOptions, Mounted } from "../test/neck/support/mount";

/**
 * The themed neck (WP-51): committed screenshots of chosen golden frames, and
 * the "Neck style" switch in the harness. The baselines are macOS headless
 * Chromium, like those of reference.spec.ts; the fonts are bundled, so only
 * anti-aliasing can differ elsewhere.
 */
test.use({ viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 });

const NECK = 'svg[data-neck="overprint"]';
const WIREFRAME = 'svg[data-reference="neck"]';
const SNAPSHOT = { animations: "disabled", maxDiffPixelRatio: 0.002 } as const;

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
      await page.goto("/").catch(() => undefined);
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
      await page.goto("/");
      await mount(page, golden, opts);
      await expect(page.locator(NECK)).toHaveScreenshot(`${file}.png`, SNAPSHOT);
    });
  }
});

test.describe("drawing", () => {
  test("a bend's amount, as really set, touches no marker", async ({ page }) => {
    await page.goto("/");
    for (const golden of ["bend-full@2400", "bend-full@3360", "bend-half@1200", "double-stop-bend@2400", "bend-release-pull@1600", "blues-12bar-bm@15840"]) {
      for (const orientation of ["horizontal", "vertical"] as const) {
        await mount(page, golden, { orientation, length: orientation === "vertical" ? 900 : 1180 });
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
          return { amounts: svg.querySelectorAll('[data-part="bend-amount"]').length, out };
        }, NECK);
        expect(overlaps.amounts, golden).toBeGreaterThan(0);
        expect(overlaps.out, `${golden} ${orientation}`).toEqual([]);
      }
    }
  });

  test("follows the browser's reduced-motion setting", async ({ page }) => {
    await page.goto("/");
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
    await page.goto("/");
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

const fixtureFile = (name: string): { name: string; mimeType: string; buffer: Buffer } => ({
  name: `${name}.atex`,
  mimeType: "text/plain",
  buffer: readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url))),
});

type HookWindow = Window & { __gtHarness?: { runtime(): { seek(t: { kind: "tick"; tick: number }): void } | undefined } };

test.describe("harness", () => {
  test.describe.configure({ timeout: 90_000 });

  const open = async (page: Page, hash = ""): Promise<void> => {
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
      new MutationObserver((list) => {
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
      (window as unknown as { __bend: () => unknown }).__bend = () => ({ log, contextChanges });
    }, NECK);
    await page.getByRole("button", { name: "Play" }).click();
    const read = (): Promise<{ log: { cy: number; onString: boolean }[]; contextChanges: number }> =>
      page.evaluate(() => (window as unknown as { __bend: () => never }).__bend());
    const travel = async (): Promise<number> => {
      const ys = (await read()).log.map((l) => l.cy);
      return ys.length === 0 ? 0 : Math.max(...ys) - Math.min(...ys);
    };
    await expect.poll(travel, { timeout: 15_000 }).toBeGreaterThan(55);
    const { log, contextChanges } = await read();
    expect(new Set(log.map((l) => l.cy)).size, "it travels, it does not jump").toBeGreaterThan(5);
    expect(log.every((l) => l.onString)).toBe(true);
    // Only the discs the bend covers and uncovers change (their labels), a handful at note boundaries; not every frame.
    expect(contextChanges).toBeLessThan(12);
    // Every face loads from the bundle (the panel itself only uses the display face).
    const missing = await page.evaluate(async () => {
      const faces = ["800 24px 'Big Shoulders Display Variable'", "400 18px 'Zilla Slab'", "600 18px 'Zilla Slab'"];
      const loaded = await Promise.all(faces.map((f) => document.fonts.load(f, "#b0123456789")));
      return faces.filter((_, i) => loaded[i]?.length === 0);
    });
    expect(missing).toEqual([]);
    expect(outside, "nothing is fetched from another host").toEqual([]);
  });

  test("the choice of neck lives in the address", async ({ page }) => {
    await open(page, "#/?neck=overprint");
    await expect(style(page).getByLabel("overprint")).toBeChecked();
    await expect(page.locator(NECK)).toBeVisible();
    await style(page).getByLabel("wireframe").check();
    await expect(page.locator(WIREFRAME)).toBeVisible();
    expect(new URL(page.url()).hash).toBe("#/");
    await style(page).getByLabel("overprint").check();
    expect(new URL(page.url()).hash).toBe("#/?neck=overprint");
    await page.reload();
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("vibrato"));
    await expect(page.locator(NECK)).toBeVisible();
  });
});
