import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { ChordDiagramVM, StrumGridVM } from "@gt/contracts";
import { LINK_ARC_MS } from "../src/reference/linkArc";
import type { GoldenMount, MountOptions, RibbonMount } from "./support/golden";

// Fixed viewport and device scale factor: the snapshots are pixel-compared.
test.use({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });

// The baselines in __screenshots__/reference.spec.ts are macOS headless Chromium
// with the system sans-serif font. The path template in playwright.config.ts has
// no {platform} (the config is outside this package's write set), so another OS
// or font set will differ: regenerate there, or compare on macOS only.
// `maxDiffPixelRatio` absorbs sub-pixel anti-aliasing noise, not layout changes.
const SNAPSHOT = { animations: "disabled", maxDiffPixelRatio: 0.002 } as const;

/** Waits for web fonts so a screenshot never captures a fallback face mid-load. */
async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Golden frames whose active marker carries a `link` (hammer, pull or slide arc). */
const LINKED_FRAMES = [
  "hammer-pull@720",
  "hammer-pull@1680",
  "tap@720",
  "tap@1200",
  "slide-legato@720",
  "bend-release-pull@1920",
  "bend-release-pull@5760",
] as const;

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
      const retryable = /Execution context was destroyed/.test(String(error));
      if (!retryable || attempt >= 4) throw error;
      // A dev-server reload can abort the navigation too; the next attempt sorts that out.
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

async function mountGolden(page: Page, name: string, opts: MountOptions = {}): Promise<GoldenMount> {
  await page.goto("/#/harness");
  return support<GoldenMount>(page, `m.mountGolden(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
}

interface DomMarker {
  key: string | null;
  kind: string | null;
  tier: string | null;
  string: number;
  fret: number;
  colorKey: string | null;
  name: string | null;
  role: string | null;
  labelText: string | null;
  cx: number;
  cy: number;
  /** Fill of the first filled element of the marker (the body of the disc, ring or diamond). */
  fill: string | null;
  /** Computed opacity of the marker group, of its label text and fill-opacity of its first filled element. */
  groupOpacity: string;
  labelOpacity: string | null;
  fillOpacity: string | null;
  hasOpacityAttr: boolean;
}

interface DomString {
  string: number;
  points: { x: number; y: number }[];
}

interface DomArc {
  via: string | null;
  markerKey: string | null;
  ariaHidden: string | null;
  path: string;
}

interface DomNeck {
  role: string | null;
  label: string | null;
  /** Number of `<title>` elements anywhere in the svg: none, so a name is announced once. */
  titleCount: number;
  markers: DomMarker[];
  strings: DomString[];
  arcs: DomArc[];
}

async function readNeck(page: Page): Promise<DomNeck> {
  return page.evaluate((selector) => {
    const svg = document.querySelector(selector);
    if (svg === null) throw new Error("no neck svg in the page");
    const markers = [...svg.querySelectorAll("[data-marker]")].map((el) => {
      const filled = el.querySelector('[fill]:not([fill="none"])');
      const label = el.querySelector('text[data-part="label"]');
      return {
        key: el.getAttribute("data-key"),
        kind: el.getAttribute("data-kind"),
        tier: el.getAttribute("data-tier"),
        string: Number(el.getAttribute("data-string")),
        fret: Number(el.getAttribute("data-fret")),
        colorKey: el.getAttribute("data-color-key"),
        name: el.getAttribute("aria-label"),
        role: el.getAttribute("role"),
        labelText: label?.textContent ?? null,
        cx: Number(el.getAttribute("data-cx")),
        cy: Number(el.getAttribute("data-cy")),
        fill: filled?.getAttribute("fill") ?? null,
        groupOpacity: getComputedStyle(el).opacity,
        labelOpacity: label === null ? null : getComputedStyle(label).opacity,
        fillOpacity: filled === null ? null : getComputedStyle(filled).fillOpacity,
        hasOpacityAttr: el.hasAttribute("opacity"),
      };
    });
    const arcs = [...svg.querySelectorAll('[data-kind="link-arc"]')].map((el) => ({
      via: el.getAttribute("data-via"),
      markerKey: el.getAttribute("data-marker-key"),
      ariaHidden: el.getAttribute("aria-hidden"),
      path: el.querySelector("path")?.getAttribute("d") ?? "",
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
      label: svg.getAttribute("aria-label"),
      titleCount: svg.querySelectorAll("title").length,
      markers,
      strings,
      arcs,
    };
  }, NECK);
}

interface DomGroup {
  role: string | null;
  label: string | null;
  titleCount: number;
}

/** Role, accessible name and `<title>` count of the outer svg of a reference renderer. */
async function readRoot(page: Page, selector: string): Promise<DomGroup> {
  return page.evaluate((sel) => {
    const svg = document.querySelector(sel);
    if (svg === null) throw new Error(`no ${sel} in the page`);
    return { role: svg.getAttribute("role"), label: svg.getAttribute("aria-label"), titleCount: svg.querySelectorAll("title").length };
  }, selector);
}

/** Mounts again in the same page (no reload), so a mounted Neck keeps its state. */
function remount(page: Page, name: string, opts: MountOptions): Promise<GoldenMount> {
  return support<GoldenMount>(page, `m.mountGolden(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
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
      // The outer svg is a group, so the per-marker names inside it reach assistive
      // technology; it carries its name in aria-label and has no <title> (no double announcement).
      expect(dom.role).toBe("group");
      expect(dom.label ?? "").not.toBe("");
      expect(dom.titleCount).toBe(0);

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
        expect((el.name ?? "").trim(), `${vm.key} has a name`).not.toBe("");
        // The label is drawn exactly when the VM has one.
        expect(el.labelText, `${vm.key} label`).toBe(vm.label);
      }
      const names = dom.markers.map((m) => m.name);
      expect(new Set(names).size, "marker names are unique").toBe(names.length);

      // Draw order: the DOM order of the markers follows ascending z.
      const zOf = new Map(mount.markers.map((m) => [m.key, m.z]));
      const zs = dom.markers.map((m) => zOf.get(m.key ?? "") ?? Number.NaN);
      expect(zs.every((z, i) => i === 0 || z >= (zs[i - 1] as number)), `z order ${zs.join(",")}`).toBe(true);

      // One link arc per active marker that has a `link`, with the right kind of link, and none otherwise.
      const linked = mount.markers.filter((m) => m.kind === "active" && m.link !== undefined);
      expect(dom.arcs, "link arcs").toHaveLength(linked.length);
      for (const vm of linked) {
        const arcs = dom.arcs.filter((a) => a.markerKey === vm.key);
        expect(arcs, `${vm.key} link arc`).toHaveLength(1);
        expect(arcs[0]?.via, `${vm.key} via`).toBe(vm.link?.via);
        expect(arcs[0]?.ariaHidden, `${vm.key} arc is decorative`).toBe("true");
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

      await fontsReady(page);
      await expect(page.locator(NECK)).toHaveScreenshot(`${name}.png`, SNAPSHOT);
    });
  }
});

test.describe("link arcs", () => {
  for (const name of LINKED_FRAMES) {
    test(`${name} draws one link arc from the previous note to the active marker`, async ({ page }) => {
      const mount = await mountGolden(page, name);
      expect(mount.engineEqual, mount.engineDiff ?? "").toBe(true);
      const active = mount.markers.filter((m) => m.kind === "active" && m.link !== undefined);
      expect(active.length, "the view-model carries a link here").toBeGreaterThan(0);

      const dom = await readNeck(page);
      expect(dom.arcs).toHaveLength(active.length);
      for (const vm of active) {
        const arc = dom.arcs.find((a) => a.markerKey === vm.key);
        expect(arc, `${vm.key} link arc`).toBeDefined();
        expect(arc?.via).toBe(vm.link?.via);
        expect(arc?.ariaHidden).toBe("true");
        // The arc ends on the marker it leads to.
        const el = byKey(dom, vm.key);
        expect(arc?.path.endsWith(`${el.cx},${el.cy}`), `${vm.key} arc ends at ${el.cx},${el.cy}: ${arc?.path}`).toBe(true);
      }
    });
  }

  test("the three kinds of link are drawn differently", async ({ page }) => {
    // hammer-pull@720 is a hammer-on, tap@720 a pull-off, slide-legato@720 a slide.
    const seen: Record<string, { text: string; curved: boolean }> = {};
    for (const name of ["hammer-pull@720", "tap@720", "slide-legato@720"]) {
      await mountGolden(page, name);
      const dom = await readNeck(page);
      expect(dom.arcs).toHaveLength(1);
      const arc = page.locator('[data-kind="link-arc"]');
      seen[dom.arcs[0]?.via ?? "?"] = {
        text: (await arc.textContent()) ?? "",
        curved: (dom.arcs[0]?.path ?? "").includes("Q"),
      };
    }
    // A hammer-on is an arc marked H, a pull-off an arc marked P, a slide a straight line.
    expect(seen).toEqual({
      hammer: { text: "H", curved: true },
      pull: { text: "P", curved: true },
      slide: { text: "", curved: false },
    });
  });

  test("with a clock the arc is drawn for 120 ms from first sight, then gone; without one it always is", async ({ page }) => {
    expect(LINK_ARC_MS).toBe(120);
    const arcCount = async (): Promise<number> => (await readNeck(page)).arcs.length;

    await mountGolden(page, "hammer-pull@720", { nowMs: 1000 });
    expect(await arcCount(), "first frame").toBe(1);
    await remount(page, "hammer-pull@720", { nowMs: 1000 + LINK_ARC_MS - 1 });
    expect(await arcCount(), "119 ms later").toBe(1);
    await remount(page, "hammer-pull@720", { nowMs: 1000 + LINK_ARC_MS });
    expect(await arcCount(), "120 ms later").toBe(0);
    await remount(page, "hammer-pull@720", { nowMs: 9000 });
    expect(await arcCount(), "long after").toBe(0);

    // A different linked marker gets its own 120 ms window from when it first appears.
    await remount(page, "hammer-pull@1680", { nowMs: 9500 });
    expect(await arcCount(), "new marker, first frame").toBe(1);
    await remount(page, "hammer-pull@1680", { nowMs: 9500 + LINK_ARC_MS - 1 });
    expect(await arcCount(), "new marker, 119 ms").toBe(1);
    await remount(page, "hammer-pull@1680", { nowMs: 9500 + LINK_ARC_MS });
    expect(await arcCount(), "new marker, 120 ms").toBe(0);

    // Static rendering (no clock) always draws it.
    await remount(page, "hammer-pull@1680", {});
    expect(await arcCount(), "no clock").toBe(1);
  });
});

test.describe("dimmed context markers", () => {
  test("dim the fill only: the label text keeps full contrast", async ({ page }) => {
    const mount = await mountGolden(page, "blues-12bar-bm@15840");
    expect(mount.engineEqual, mount.engineDiff ?? "").toBe(true);
    const dom = await readNeck(page);
    const dimmed = dom.markers.filter((m) => m.tier === "dimmed");
    expect(dimmed.length, "dimmed markers in this frame").toBeGreaterThan(0);
    const labelled = dimmed.filter((m) => m.labelText !== null);
    expect(labelled.length, "dimmed markers with a label").toBeGreaterThan(0);
    for (const m of dimmed) {
      expect(m.hasOpacityAttr, `${m.key} has no group opacity`).toBe(false);
      expect(m.groupOpacity, `${m.key} group opacity`).toBe("1");
      expect(Number(m.fillOpacity), `${m.key} fill is dimmed`).toBeLessThan(1);
      if (m.labelOpacity !== null) expect(m.labelOpacity, `${m.key} label opacity`).toBe("1");
    }
  });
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
    // The fill is read from the marker's first filled element, which is the colour
    // of the disc only for a filled round shape; pin the shape this relies on.
    expect(finger.markers.filter((m) => m.kind === "active").map((m) => m.shape)).toEqual(["circle"]);
    const byFinger = onlyKind(await readNeck(page), "active");
    expect(byFinger.colorKey).toMatch(/^finger:/);

    await mountGolden(page, "blues-12bar-bm@1440", { colorBy: "role" });
    const byRole = onlyKind(await readNeck(page), "active");
    expect(byRole.colorKey).toMatch(/^role:/);

    expect(byRole.fill).toMatch(/^#[0-9a-f]{6}$/);
    expect(byFinger.fill).toMatch(/^#[0-9a-f]{6}$/);
    expect(byRole.fill).not.toBe(byFinger.fill);
  });
});

test.describe("tab ribbon", () => {
  for (const [fixture, text] of [
    ["bend-full", "full"],
    ["bend-half", "1/2"],
  ] as const) {
    test(`${fixture} shows the bend amount "${text}"`, async ({ page }) => {
      await page.goto("/#/harness");
      const ribbon = await support<RibbonMount>(page, `m.mountRibbon(${JSON.stringify(fixture)}, 2400)`);
      const vmTexts = ribbon.glyphs.filter((g) => g.kind === "bend").map((g) => g.text);
      expect(vmTexts).toContain(text);

      const svg = page.locator('svg[data-reference="tab-ribbon"]');
      await expect(svg).toHaveAttribute("role", "group");
      const root = await readRoot(page, 'svg[data-reference="tab-ribbon"]');
      expect(root.label ?? "").not.toBe("");
      expect(root.titleCount).toBe(0);
      const drawn = await svg.locator('[data-glyph-kind="bend"] text').allTextContents();
      expect(drawn).toContain(text);
      // Glyph groups keep their names as role="img".
      await expect(svg.locator('[data-glyph-kind="bend"]').first()).toHaveAttribute("role", "img");
      await expect(svg.locator('[data-glyph-kind="bend"]').first()).toHaveAttribute("aria-label", /^bend /);
    });
  }

  test("each fret number has an accessible name like 'string 3, fret 5'", async ({ page }) => {
    await page.goto("/#/harness");
    const ribbon = await support<RibbonMount>(page, `m.mountRibbon("bend-full", 2400)`);
    const svg = page.locator('svg[data-reference="tab-ribbon"]');
    const frets = svg.locator('[data-part="fret"]');
    await expect(frets).toHaveCount(ribbon.frets.length);
    expect(ribbon.frets.length).toBeGreaterThan(0);
    const names = await frets.evaluateAll((els) => els.map((el) => [el.getAttribute("role"), el.getAttribute("aria-label")]));
    for (const [i, [role, name]] of names.entries()) {
      expect(role, `fret ${i} role`).toBe("img");
      expect(name, `fret ${i} name`).toMatch(/^string \d+, (fret \d+(, ghost note)?|dead note)$/);
    }
    const first = ribbon.frets[0];
    expect(names[0]?.[1]).toBe(`string ${first?.string}, fret ${first?.text}`);
  });

  test("the moving playhead is hidden from assistive technology", async ({ page }) => {
    await page.goto("/#/harness");
    await support<RibbonMount>(page, `m.mountRibbon("bend-full", 2400)`);
    const playhead = page.locator('svg[data-reference="tab-ribbon"] [data-part="playhead"]');
    await expect(playhead).toHaveAttribute("aria-hidden", "true");
    await expect(playhead).not.toHaveAttribute("role", /.*/);
    await expect(playhead).not.toHaveAttribute("aria-label", /.*/);
  });

  test("the loop is named from its bars", async ({ page }) => {
    await page.goto("/#/harness");
    await support<RibbonMount>(page, `m.mountRibbon("blues-12bar-bm", 0, [2, 4])`);
    const loop = page.locator('svg[data-reference="tab-ribbon"] [data-part="loop"]');
    await expect(loop).toHaveAttribute("role", "img");
    await expect(loop).toHaveAttribute("aria-label", "loop from bar 2 to bar 4");
  });
});

test.describe("chord diagram", () => {
  test("x32010 shows three dots, two open marks and one muted mark", async ({ page }) => {
    await page.goto("/#/harness");
    const vm = await support<ChordDiagramVM>(page, "m.mountChord()");
    expect(vm.dots).toHaveLength(3);
    expect(vm.open).toHaveLength(2);
    expect(vm.muted).toHaveLength(1);

    const svg = page.locator('svg[data-reference="chord-diagram"]');
    await expect(svg).toHaveAttribute("role", "group");
    const root = await readRoot(page, 'svg[data-reference="chord-diagram"]');
    expect(root.label ?? "").not.toBe("");
    expect(root.titleCount).toBe(0);
    // Dots, open and muted marks keep their names as role="img".
    for (const part of ["dot", "open", "muted"]) {
      const roles = await svg.locator(`[data-part="${part}"]`).evaluateAll((els) => els.map((el) => [el.getAttribute("role"), el.getAttribute("aria-label")]));
      expect(roles.length, part).toBeGreaterThan(0);
      for (const [role, name] of roles) {
        expect(role, part).toBe("img");
        expect(name ?? "", part).not.toBe("");
      }
    }
    await expect(svg.locator('[data-part="dot"]')).toHaveCount(3);
    await expect(svg.locator('[data-part="open"]')).toHaveCount(2);
    await expect(svg.locator('[data-part="muted"]')).toHaveCount(1);
    await expect(svg.locator('[data-part="dot"][data-root="true"]')).toHaveCount(vm.dots.filter((d) => d.isRoot).length);
    await expect(svg.locator('[data-part="name"]')).toHaveText(vm.name);
    await expect(svg.locator('[data-part="position"]')).toHaveText(`${vm.index} of ${vm.count}`);
  });

  test('the base fret label "12fr" fits inside the drawing, left of the grid', async ({ page }) => {
    await page.goto("/#/harness");
    const vm = await support<ChordDiagramVM>(page, `m.mountChord("12fr")`);
    expect(vm.baseFret).toBe(12);
    const box = await page.evaluate(() => {
      const text = document.querySelector('svg[data-reference="chord-diagram"] [data-part="base-fret"]') as SVGTextElement | null;
      const grid = document.querySelector('svg[data-reference="chord-diagram"] [data-part="fret-line"]') as SVGLineElement | null;
      if (text === null || grid === null) throw new Error("no base fret label or grid");
      const b = text.getBBox();
      return { text: text.textContent, left: b.x, right: b.x + b.width, gridLeft: Number(grid.getAttribute("x1")) };
    });
    expect(box.text).toBe("12fr");
    expect(box.left, `label keeps a margin inside the svg (${box.left})`).toBeGreaterThanOrEqual(8);
    expect(box.right, "label ends before the grid").toBeLessThanOrEqual(box.gridLeft);
  });
});

test.describe("strum grid", () => {
  test("shows the current slot", async ({ page }) => {
    await page.goto("/#/harness");
    const vm = await support<StrumGridVM>(page, "m.mountStrum(960)");
    expect(vm.current).not.toBeNull();

    const svg = page.locator('svg[data-reference="strum-grid"]');
    await expect(svg).toHaveAttribute("role", "group");
    const root = await readRoot(page, 'svg[data-reference="strum-grid"]');
    expect(root.label ?? "").not.toBe("");
    expect(root.titleCount).toBe(0);
    await expect(svg.locator('[data-part="slot"]')).toHaveCount(vm.slots.length);
    // Slots keep their names as role="img".
    const slotRoles = await svg.locator('[data-part="slot"]').evaluateAll((els) => els.map((el) => el.getAttribute("role")));
    expect(new Set(slotRoles)).toEqual(new Set(["img"]));
    const current = svg.locator('[data-part="slot"][data-current="true"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute("data-index", String(vm.current));
    await expect(current).toHaveAttribute("aria-current", "true");
  });

  test("shows no current slot when stopped", async ({ page }) => {
    await page.goto("/#/harness");
    const vm = await support<StrumGridVM>(page, "m.mountStrum(null)");
    expect(vm.current).toBeNull();
    const svg = page.locator('svg[data-reference="strum-grid"]');
    await expect(svg.locator('[data-part="slot"]')).toHaveCount(vm.slots.length);
    await expect(svg.locator('[data-current="true"]')).toHaveCount(0);
  });

  test("honours size.height: the arrows, marks and counts stay inside, and scale with it", async ({ page }) => {
    await page.goto("/#/harness");
    const layout = async (height: number) => {
      await support<StrumGridVM>(page, `m.mountStrum(960, { width: 300, height: ${height} })`);
      return page.evaluate(() => {
        const svg = document.querySelector('svg[data-reference="strum-grid"]') as SVGSVGElement;
        const bottoms = (part: string): number =>
          Math.max(...[...svg.querySelectorAll(`[data-part="${part}"]`)].map((el) => (el as SVGGraphicsElement).getBBox().y + (el as SVGGraphicsElement).getBBox().height));
        return {
          height: Number(svg.getAttribute("height")),
          viewBox: svg.getAttribute("viewBox"),
          arrows: bottoms("arrow"),
          counts: bottoms("count"),
        };
      });
    };
    const small = await layout(80);
    const tall = await layout(200);
    expect(small.height).toBe(80);
    expect(small.viewBox).toBe("0 0 300 80");
    expect(tall.height).toBe(200);
    expect(small.arrows, "arrows inside the small grid").toBeLessThan(80);
    expect(small.counts, "counts inside the small grid").toBeLessThanOrEqual(80);
    expect(tall.arrows, "arrows grow with the height").toBeGreaterThan(small.arrows + 40);
  });
});
