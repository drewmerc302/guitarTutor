import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { ChordDiagramVM, StrumGridVM } from "@gt/contracts";
import type { GoldenMount, MountOptions, RibbonMount } from "./support/golden";

// Fixed viewport and device scale factor: the snapshots are pixel-compared.
test.use({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });

const GOLDEN_DIR = fileURLToPath(new URL("../../../packages/lens/test/frame/golden/", import.meta.url));
const goldenNames = readdirSync(GOLDEN_DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length))
  .sort();

const NECK = 'svg[data-reference="neck"]';

/**
 * Runs `call` (a JS expression over the support module `m`) in the page. The
 * support module is loaded through the Vite dev server, which may reload the
 * page once the first time it discovers the engine dependencies; retry then.
 */
async function support<T>(page: Page, call: string): Promise<T> {
  const expression = `import("/e2e/support/golden.ts").then((m) => ${call})`;
  for (let attempt = 0; ; attempt++) {
    try {
      return await page.evaluate<T>(expression);
    } catch (error) {
      const retryable = /Execution context was destroyed|navigation|Target closed/i.test(String(error));
      if (!retryable || attempt >= 4) throw error;
      // A dev-server reload can abort the navigation too; the next attempt sorts that out.
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/").catch(() => undefined);
    }
  }
}

async function mountGolden(page: Page, name: string, opts: MountOptions = {}): Promise<GoldenMount> {
  await page.goto("/");
  return support<GoldenMount>(page, `m.mountGolden(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
}

interface DomMarker {
  key: string | null;
  kind: string | null;
  string: number;
  fret: number;
  colorKey: string | null;
  name: string | null;
  role: string | null;
  labelText: string | null;
  cx: number;
  cy: number;
  fill: string | null;
}

interface DomString {
  string: number;
  points: { x: number; y: number }[];
}

interface DomNeck {
  role: string | null;
  title: string | null;
  markers: DomMarker[];
  strings: DomString[];
}

async function readNeck(page: Page): Promise<DomNeck> {
  return page.evaluate((selector) => {
    const svg = document.querySelector(selector);
    if (svg === null) throw new Error("no neck svg in the page");
    const markers = [...svg.querySelectorAll("[data-marker]")].map((el) => ({
      key: el.getAttribute("data-key"),
      kind: el.getAttribute("data-kind"),
      string: Number(el.getAttribute("data-string")),
      fret: Number(el.getAttribute("data-fret")),
      colorKey: el.getAttribute("data-color-key"),
      name: el.getAttribute("aria-label"),
      role: el.getAttribute("role"),
      labelText: el.querySelector('text[data-part="label"]')?.textContent ?? null,
      cx: Number(el.getAttribute("data-cx")),
      cy: Number(el.getAttribute("data-cy")),
      fill: el.querySelector('[data-part="body"]')?.getAttribute("fill") ?? null,
    }));
    const strings = [...svg.querySelectorAll("[data-string-line]")].map((el) => ({
      string: Number(el.getAttribute("data-string-line")),
      points: (el.getAttribute("points") ?? "")
        .trim()
        .split(/\s+/)
        .map((pair) => {
          const [x, y] = pair.split(",").map(Number);
          return { x: x ?? Number.NaN, y: y ?? Number.NaN };
        }),
    }));
    return {
      role: svg.getAttribute("role"),
      title: svg.querySelector(":scope > title")?.textContent ?? null,
      markers,
      strings,
    };
  }, NECK);
}

const countBy = (items: readonly { kind: string | null }[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const i of items) out[i.kind ?? "?"] = (out[i.kind ?? "?"] ?? 0) + 1;
  return out;
};

function byKey(dom: DomNeck, key: string): DomMarker {
  const found = dom.markers.find((m) => m.key === key);
  if (found === undefined) throw new Error(`no marker ${key} in the DOM`);
  return found;
}

function onlyKind(dom: DomNeck, kind: string): DomMarker {
  const found = dom.markers.filter((m) => m.kind === kind);
  expect(found, `markers of kind ${kind}`).toHaveLength(1);
  return found[0] as DomMarker;
}

test.describe("golden frames", () => {
  for (const name of goldenNames) {
    test(name, async ({ page }) => {
      const mount = await mountGolden(page, name);

      // Pinned to engine truth: a committed golden that differs from a fresh
      // frameAt is an engine issue to report, never something to refresh here.
      expect(mount.engineEqual, `golden ${name} differs from a fresh frameAt at ${mount.engineDiff ?? "?"}`).toBe(true);

      const dom = await readNeck(page);
      expect(dom.role).toBe("img");
      expect(dom.title ?? "").not.toBe("");

      // One DOM element per view-model marker, by kind.
      expect(dom.markers).toHaveLength(mount.markers.length);
      expect(countBy(dom.markers)).toEqual(countBy(mount.markers));

      // Each marker's position, colour key and accessible name match its VM.
      for (const vm of mount.markers) {
        const el = byKey(dom, vm.key);
        expect(el.kind, vm.key).toBe(vm.kind);
        expect(el.string, vm.key).toBe(vm.string);
        expect(el.fret, vm.key).toBe(vm.fret);
        expect(el.colorKey, vm.key).toBe(vm.colorKey);
        expect(el.role, vm.key).toBe("img");
        expect(el.name, vm.key).toBe(vm.a11yLabel);
        // The label is drawn exactly when the VM has one.
        expect(el.labelText, `${vm.key} label`).toBe(vm.label);
      }

      // A context marker covered by an active marker's travel has no label.
      for (const pos of mount.suppressed) {
        const covered = mount.markers.filter(
          (m) => (m.kind === "context" || m.kind === "visiting") && m.string === pos.string && m.fret === pos.fret,
        );
        for (const vm of covered) {
          expect(vm.label, `${vm.key} is suppressed`).toBeNull();
          expect(byKey(dom, vm.key).labelText, `${vm.key} is suppressed`).toBeNull();
        }
      }

      await expect(page.locator(NECK)).toHaveScreenshot(`${name}.png`, { animations: "disabled" });
    });
  }
});

test.describe("behaviours", () => {
  test("depiction along moves the marker along the string and keeps it on the string", async ({ page }) => {
    const mount = await mountGolden(page, "bend-full@2400", { depiction: "along" });
    expect(mount.engineEqual, mount.engineDiff ?? "").toBe(true);
    const dom = await readNeck(page);
    const active = onlyKind(dom, "active");
    const origin = onlyKind(dom, "bend-origin");
    const line = dom.strings.find((s) => s.string === active.string);
    expect(line, "the bent string").toBeDefined();
    // Not deflected: two points on one horizontal line.
    expect(line?.points).toHaveLength(2);
    const stringY = line?.points[0]?.y as number;
    expect(line?.points[1]?.y).toBeCloseTo(stringY, 2);

    expect(active.cx).toBeGreaterThan(origin.cx + 1);
    expect(active.cy).toBeCloseTo(stringY, 1);
    expect(origin.cy).toBeCloseTo(stringY, 1);
  });

  test("depiction across moves the marker off the string and bends the string", async ({ page }) => {
    await mountGolden(page, "bend-full@2400", { depiction: "across" });
    const dom = await readNeck(page);
    const active = onlyKind(dom, "active");
    const origin = onlyKind(dom, "bend-origin");
    expect(active.cx).toBeCloseTo(origin.cx, 1);
    expect(Math.abs(active.cy - origin.cy)).toBeGreaterThan(1);
    const line = dom.strings.find((s) => s.string === active.string);
    expect(line?.points).toHaveLength(3);
    expect(line?.points[1]?.y).toBeCloseTo(active.cy, 1);
  });

  test("acrossPerSemitone 0.25 draws half the deflection of 0.5 on bend-full@3360", async ({ page }) => {
    const deflection = async (acrossPerSemitone: number): Promise<number> => {
      await mountGolden(page, "bend-full@3360", { acrossPerSemitone });
      const dom = await readNeck(page);
      const active = onlyKind(dom, "active");
      const points = dom.strings.find((s) => s.string === active.string)?.points ?? [];
      expect(points, "deflected string path").toHaveLength(3);
      return Math.abs((points[1]?.y as number) - (points[0]?.y as number));
    };
    const quarter = await deflection(0.25);
    const half = await deflection(0.5);
    expect(half).toBeGreaterThan(5);
    expect(quarter / half).toBeCloseTo(0.5, 2);
  });

  test("colorBy role and finger switch the active marker's colour key and fill", async ({ page }) => {
    const finger = await mountGolden(page, "blues-12bar-bm@1440", { colorBy: "finger" });
    expect(finger.engineEqual, finger.engineDiff ?? "").toBe(true);
    const byFinger = onlyKind(await readNeck(page), "active");
    expect(byFinger.colorKey).toMatch(/^finger:/);

    await mountGolden(page, "blues-12bar-bm@1440", { colorBy: "role" });
    const byRole = onlyKind(await readNeck(page), "active");
    expect(byRole.colorKey).toMatch(/^role:/);

    expect(byRole.fill).not.toBeNull();
    expect(byFinger.fill).not.toBeNull();
    expect(byRole.fill).not.toBe(byFinger.fill);
  });
});

test.describe("tab ribbon", () => {
  for (const [fixture, text] of [
    ["bend-full", "full"],
    ["bend-half", "1/2"],
  ] as const) {
    test(`${fixture} shows the bend amount "${text}"`, async ({ page }) => {
      await page.goto("/");
      const ribbon = await support<RibbonMount>(page, `m.mountRibbon(${JSON.stringify(fixture)}, 2400)`);
      const vmTexts = ribbon.glyphs.filter((g) => g.kind === "bend").map((g) => g.text);
      expect(vmTexts).toContain(text);

      const svg = page.locator('svg[data-reference="tab-ribbon"]');
      await expect(svg).toHaveAttribute("role", "img");
      const drawn = await svg.locator('[data-glyph-kind="bend"] text').allTextContents();
      expect(drawn).toContain(text);
    });
  }
});

test.describe("chord diagram", () => {
  test("x32010 shows three dots, two open marks and one muted mark", async ({ page }) => {
    await page.goto("/");
    const vm = await support<ChordDiagramVM>(page, "m.mountChord()");
    expect(vm.dots).toHaveLength(3);
    expect(vm.open).toHaveLength(2);
    expect(vm.muted).toHaveLength(1);

    const svg = page.locator('svg[data-reference="chord-diagram"]');
    await expect(svg).toHaveAttribute("role", "img");
    await expect(svg.locator('[data-part="dot"]')).toHaveCount(3);
    await expect(svg.locator('[data-part="open"]')).toHaveCount(2);
    await expect(svg.locator('[data-part="muted"]')).toHaveCount(1);
    await expect(svg.locator('[data-part="dot"][data-root="true"]')).toHaveCount(vm.dots.filter((d) => d.isRoot).length);
    await expect(svg.locator('[data-part="name"]')).toHaveText(vm.name);
    await expect(svg.locator('[data-part="position"]')).toHaveText(`${vm.index} of ${vm.count}`);
  });
});

test.describe("strum grid", () => {
  test("shows the current slot", async ({ page }) => {
    await page.goto("/");
    const vm = await support<StrumGridVM>(page, "m.mountStrum(960)");
    expect(vm.current).not.toBeNull();

    const svg = page.locator('svg[data-reference="strum-grid"]');
    await expect(svg).toHaveAttribute("role", "img");
    await expect(svg.locator('[data-part="slot"]')).toHaveCount(vm.slots.length);
    const current = svg.locator('[data-part="slot"][data-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute("data-index", String(vm.current));
    await expect(current).toHaveAttribute("aria-current", "true");
  });

  test("shows no current slot when stopped", async ({ page }) => {
    await page.goto("/");
    const vm = await support<StrumGridVM>(page, "m.mountStrum(null)");
    expect(vm.current).toBeNull();
    const svg = page.locator('svg[data-reference="strum-grid"]');
    await expect(svg.locator('[data-part="slot"]')).toHaveCount(vm.slots.length);
    await expect(svg.locator('[data-current="true"]')).toHaveCount(0);
  });
});
