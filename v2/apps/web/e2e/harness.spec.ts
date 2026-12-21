import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { gp3 } from "./support/hostile";

/**
 * The import harness page in headless Chromium (WP-44): load a file through
 * the file input, the import report, the track picker, the player, every Gate
 * H switch, calibration, and the containment of untrusted files (a hung or
 * dying worker). Node side only: it drives the page through its labelled
 * controls and `[data-*]` attributes. The hostile shapes are measured in
 * e2e/hostile.spec.ts.
 */

const fixturePath = (name: string): string => fileURLToPath(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));

interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const fixtureFile = (name: string): UploadFile => ({
  name: `${name}.atex`,
  mimeType: "text/plain",
  buffer: readFileSync(fixturePath(name)),
});

const textFile = (name: string, text: string): UploadFile => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });

/** Two tracks with different string counts: a six-string guitar (the default) and a four-string bass. */
const TWO_TRACKS = textFile(
  "two-tracks.atex",
  [
    '\\title "Two tracks"',
    "\\tempo 120",
    '\\track "Guitar"',
    "\\staff {tabs}",
    "\\tuning (E4 B3 G3 D3 A2 E2)",
    "3.3.4 5.6.4 3.3.4 0.5.4 |",
    "3.3.4 5.6.4 3.3.4 0.5.4",
    '\\track "Bass"',
    "\\staff {tabs}",
    "\\tuning (G2 D2 A1 E1)",
    "3.4.4 5.3.4 3.4.4 0.2.4 |",
    "3.4.4 5.3.4 3.4.4 0.2.4",
  ].join("\n"),
);

/** A piece of one bar. */
const ONE_BAR = textFile(
  "one-bar.atex",
  ['\\title "One bar"', "\\tempo 120", '\\track "Guitar"', "\\staff {tabs}", "\\tuning (E4 B3 G3 D3 A2 E2)", "3.3.4 3.3.4 3.3.4 3.3.4"].join("\n"),
);

/** What the dev build exposes on `window` for tests (src/harness, `import.meta.env.DEV` only). */
interface DevHook {
  workerFactory?: () => unknown;
  runtime(): { seek(target: { kind: "tick"; tick: number } | { kind: "bar"; bar: number }): void } | undefined;
  /** The audio context's current time, seconds. */
  contextTime(): number;
  /** The context times of the calibration clicks the runtime scheduled (what its own sink was given). */
  clickTimes(): number[];
  /** Taps once per calibration click k at click k + offsets[k] ms (the click's own scheduled time), through the Tap button's own code path. */
  tapOffsets(offsetsMs: number[]): void;
}
type HookWindow = Window & { __gtHarness?: DevHook };

const OUTCOME = '[data-testid="import-report"], [data-testid="import-failure"]';
const outcome = (page: Page): Locator => page.locator(OUTCOME).first();

/** Opens the page and waits for the harness. */
async function open(page: Page): Promise<void> {
  await page.goto("/#/harness");
  await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
}

/**
 * Chooses a file and waits for the import to end. (vite.config.ts lists the
 * import worker as a scan entry, so the dev server has the worker's
 * dependencies optimized up front and does not reload the page on the first
 * file.)
 */
async function choose(page: Page, file: UploadFile, timeout = 30_000): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(file);
  await outcome(page).waitFor({ timeout });
}

/** Opens the page with a fixture loaded and a piece ready. */
async function openWith(page: Page, name: string): Promise<void> {
  await open(page);
  await choose(page, fixtureFile(name));
  await expect(page.getByTestId("import-report")).toBeVisible();
  await expect(page.locator('[data-reference="neck"]')).toBeVisible();
}

const readout = async (page: Page, name: string): Promise<string> => (await page.locator(`[data-readout="${name}"]`).innerText()).trim();
const numberReadout = async (page: Page, name: string): Promise<number> => Number(await readout(page, name));

interface Marker {
  key: string;
  color: string;
  cx: number;
  cy: number;
  string: number;
  label: string;
}

const markers = (page: Page, kind: string): Promise<Marker[]> =>
  page.$$eval(`[data-reference="neck"] [data-marker][data-kind="${kind}"]`, (els) =>
    els.map((e) => {
      const d = (e as unknown as { dataset: Record<string, string> }).dataset;
      return { key: d.key ?? "", color: d.colorKey ?? "", cx: Number(d.cx), cy: Number(d.cy), string: Number(d.string), label: e.getAttribute("aria-label") ?? "" };
    }),
  );

/** The visually hidden polite status region (an explicit `role="status"`; an `<output>` has the role implicitly and is not meant). */
const announcer = (page: Page): Locator => page.locator('[role="status"]');
const group = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });
const neckStrings = (page: Page): Locator => page.locator("[data-reference=\"neck\"] [data-string-line]");

async function seek(page: Page, target: { kind: "tick"; tick: number } | { kind: "bar"; bar: number }): Promise<void> {
  await page.evaluate((t) => {
    const hook = (window as HookWindow).__gtHarness;
    hook?.runtime()?.seek(t);
  }, target);
  await page.waitForTimeout(150);
}

/** Errors the page throws; a test that must not blank the page asserts this is empty. */
function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test.describe("import harness", () => {
  test.describe.configure({ timeout: 90_000 });

  test("a: loads blues-12bar-bm through the file input, plays, and the readouts move", async ({ page }) => {
    await open(page);
    await choose(page, fixtureFile("blues-12bar-bm"));
    const report = page.getByTestId("import-report");
    await expect(report).toContainText("alphatex");
    await expect(report).toContainText("Guitar");
    await expect(page.getByRole("combobox", { name: "Track" }).locator("option:checked")).toContainText("Guitar");
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();

    await page.getByRole("button", { name: "Play" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    const first = await numberReadout(page, "tick");
    await expect.poll(() => numberReadout(page, "tick"), { timeout: 5000 }).toBeGreaterThan(first + 200);
    await expect.poll(async () => (await markers(page, "active")).length, { timeout: 5000 }).toBeGreaterThan(0);
    await expect.poll(() => numberReadout(page, "fps"), { timeout: 5000 }).toBeGreaterThan(0);
    expect(Number.isFinite(await numberReadout(page, "fps"))).toBe(true);
    expect(Number.isFinite(await numberReadout(page, "offset"))).toBe(true);
    expect(await readout(page, "clock")).toBe("metric");
    expect(await readout(page, "state")).toBe("playing");

    await page.getByRole("button", { name: "Pause" }).click();
    await page.waitForTimeout(300);
    const paused = await numberReadout(page, "tick");
    await page.waitForTimeout(500);
    expect(await numberReadout(page, "tick")).toBe(paused);
    expect(await readout(page, "state")).toBe("paused");
  });

  test("b: every Gate H switch changes what is drawn", async ({ page }) => {
    await openWith(page, "bend-full");
    await page.getByRole("button", { name: "Stop" }).click();
    await seek(page, { kind: "tick", tick: 3360 }); // the hold of the full bend

    // Bend depiction: across moves the marker across the strings, along moves it along the neck.
    await group(page, "Bend depiction").getByLabel("across").check();
    const across = (await markers(page, "active"))[0];
    await group(page, "Bend depiction").getByLabel("along").check();
    const along = (await markers(page, "active"))[0];
    expect(across).toBeDefined();
    expect(along).toBeDefined();
    if (across === undefined || along === undefined) return;
    expect(Math.abs(across.cy - along.cy)).toBeGreaterThan(2); // across shifts y
    expect(Math.abs(across.cx - along.cx)).toBeGreaterThan(2); // along shifts x

    // The deflection constant: 0.25 halves the across displacement of 0.5. Along has no across shift, so its y is the rest.
    await group(page, "Bend depiction").getByLabel("across").check();
    const constant = page.getByRole("spinbutton", { name: /Deflection constant/ });
    await constant.fill("0.5");
    const at05 = (await markers(page, "active"))[0];
    await constant.fill("0.25");
    const at025 = (await markers(page, "active"))[0];
    expect(at05 && at025).toBeTruthy();
    if (at05 === undefined || at025 === undefined) return;
    const d05 = Math.abs(at05.cy - along.cy);
    const d025 = Math.abs(at025.cy - along.cy);
    expect(d05).toBeGreaterThan(2);
    expect(d025 / d05).toBeGreaterThan(0.45);
    expect(d025 / d05).toBeLessThan(0.55);
    await expect(page.locator('[data-readout="deflection"]')).toHaveText("0.25");

    // Sounding-note colour.
    await group(page, "Sounding-note colour").getByLabel("finger").check();
    expect((await markers(page, "active"))[0]?.color).toMatch(/^finger:/);
    await group(page, "Sounding-note colour").getByLabel("role").check();
    expect((await markers(page, "active"))[0]?.color).toMatch(/^role:/);

    // Lookahead, at the start of the piece: next shows rings for the next note only, bar adds the dots of the rest of the bar.
    await page.getByRole("button", { name: "Stop" }).click();
    await seek(page, { kind: "tick", tick: 0 });
    await group(page, "Lookahead").getByLabel("off").check();
    expect(await markers(page, "upcoming")).toHaveLength(0);
    await group(page, "Lookahead").getByLabel("next").check();
    const next = await markers(page, "upcoming");
    expect(next.length).toBeGreaterThan(0);
    expect(next.every((m) => m.label.includes("next note"))).toBe(true);
    expect(next.some((m) => m.label.includes("coming up"))).toBe(false);
    await group(page, "Lookahead").getByLabel("bar").check();
    const bar = await markers(page, "upcoming");
    expect(bar.length).toBeGreaterThan(next.length);
    expect(bar.filter((m) => m.label.includes("next note"))).toHaveLength(next.length);
    expect(bar.filter((m) => m.label.includes("coming up")).length).toBeGreaterThan(0); // the dots of the rest of the bar

    // Camera: the full neck shows strictly more frets than the following window.
    await group(page, "Camera").getByLabel("follow").check();
    const follow = await page.locator('[data-reference="neck"] [data-fret-wire]').count();
    await group(page, "Camera").getByLabel("full").check();
    const full = await page.locator('[data-reference="neck"] [data-fret-wire]').count();
    expect(follow).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(follow);
  });

  test("c: speed 50% advances ticks at half the rate of 100%", async ({ page }) => {
    await openWith(page, "blues-12bar-bm");
    const rate = async (speed: string): Promise<number> => {
      await page.getByRole("button", { name: "Stop" }).click();
      await group(page, "Speed").getByLabel(speed).check();
      await page.getByRole("button", { name: "Play" }).click();
      await page.waitForTimeout(300);
      const t0 = await numberReadout(page, "tick");
      const w0 = Date.now();
      await page.waitForTimeout(1500);
      const t1 = await numberReadout(page, "tick");
      const dt = (Date.now() - w0) / 1000;
      await page.getByRole("button", { name: "Pause" }).click();
      return (t1 - t0) / dt;
    };
    const full = await rate("100%");
    const half = await rate("50%");
    expect(full).toBeGreaterThan(500);
    expect(Math.abs(half / full - 0.5)).toBeLessThan(0.075); // within 15% of half
  });

  test("d: a loop of bars 1 to 2 stays in bars 1 to 2; step mode moves one group per arrow key", async ({ page }) => {
    await openWith(page, "blues-12bar-bm");
    await page.getByLabel("Loop", { exact: true }).check();
    await page.getByRole("spinbutton", { name: "Loop from bar" }).fill("1");
    await page.getByRole("spinbutton", { name: "Loop to bar" }).fill("2");
    await page.getByRole("button", { name: "Play" }).click();
    const seen = new Set<number>();
    const until = Date.now() + 12_500; // three loops of two bars at 120 bpm
    while (Date.now() < until) {
      seen.add(await numberReadout(page, "bar"));
      await page.waitForTimeout(100);
    }
    expect([...seen].sort()).toEqual([1, 2]);
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByLabel("Loop", { exact: true }).uncheck();

    await page.getByRole("button", { name: "Stop" }).click();
    await page.getByLabel("Step mode").check();
    await expect.poll(() => readout(page, "clock")).toBe("step");
    const g0 = await numberReadout(page, "group");
    const before = (await markers(page, "active")).map((m) => m.key).join();
    await page.getByTestId("player").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => numberReadout(page, "group")).toBe(g0 + 1);
    const after = (await markers(page, "active")).map((m) => m.key).join();
    expect(after).not.toBe(before);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => numberReadout(page, "group")).toBe(g0 + 2);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => numberReadout(page, "group")).toBe(g0 + 1);
    await page.getByRole("button", { name: "Step back" }).click();
    await expect.poll(() => numberReadout(page, "group")).toBe(g0);
    await page.getByRole("button", { name: "Step forward" }).click();
    await expect.poll(() => numberReadout(page, "group")).toBe(g0 + 1);
  });

  test("e: calibration measures offsets injected at the runtime's own clicks and Apply sets the latency offset", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Start calibration" }).click();
    await expect(page.getByRole("button", { name: "Tap" })).toBeVisible();
    await expect.poll(async () => page.getByTestId("flash").getAttribute("data-on"), { timeout: 4000, intervals: [10] }).toBe("true");
    // Wait on the audio clock until eight clicks have sounded (not a fixed time).
    await expect
      .poll(() => page.evaluate(() => (window as HookWindow).__gtHarness?.clickTimes().filter((c) => c <= ((window as HookWindow).__gtHarness?.contextTime() ?? 0)).length ?? 0), {
        timeout: 15_000,
        intervals: [50],
      })
      .toBeGreaterThanOrEqual(8);
    await page.evaluate(() => (window as HookWindow).__gtHarness?.tapOffsets([38, 40, 42, 40, 41, 39, 40, 40]));
    await page.getByRole("button", { name: "Finish calibration" }).click();
    const measured = Number((await page.locator('[data-field="cal-measured"]').innerText()).replace(/[^0-9.+-]/g, ""));
    expect(Math.abs(measured - 40)).toBeLessThanOrEqual(2);
    await expect(page.locator('[data-field="cal-spread"]')).toBeVisible();
    const suggested = Number((await page.locator('[data-field="cal-suggested"]').innerText()).replace(/[^0-9.+-]/g, ""));
    await page.getByRole("button", { name: "Apply offset" }).click();
    await expect(page.getByRole("spinbutton", { name: "Latency offset (ms)" })).toHaveValue(String(Math.round(suggested)));
  });

  test("f: drop-d-capo2 shows its tuning and capo; repeat-endings is unrolled in the ribbon", async ({ page }) => {
    await openWith(page, "drop-d-capo2");
    await expect(page.locator('[data-field="tuning"]').first()).toContainText("38");
    await expect(page.locator('[data-field="tuning"]').first()).toContainText("64");
    await expect(page.locator('[data-field="capo"]').first()).toHaveText("2");

    await choose(page, fixtureFile("repeat-endings"));
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    const bars = await readout(page, "bar-count");
    expect(Number(bars)).toBeGreaterThan(5); // the file writes 5 bars
    await seek(page, { kind: "bar", bar: Number(bars) - 1 });
    const labels = await page.locator('[data-reference="tab-ribbon"] [data-part="bar-label"]').allTextContents(); // SVG text has no innerText
    expect(labels.some((l) => l.includes("("))).toBe(true);
  });

  test("g: a corrupt or unrecognised file shows a typed failure, announced once, and nothing is added", async ({ page }) => {
    await open(page);
    await choose(page, fixtureFile("blues-12bar-bm")); // something is loaded first
    const random = Buffer.alloc(2000);
    for (let i = 0; i < random.length; i++) random[i] = (i * 2654435761) >>> 24;
    await choose(page, { name: "junk.bin", mimeType: "application/octet-stream", buffer: random });
    await expect(page.getByTestId("import-failure")).toContainText(/unrecognised-format|corrupt-file/);
    await expect(page.getByTestId("import-report")).toHaveCount(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Track" })).toHaveCount(0);
    // The failure is announced by its alert alone, not a second time in the status region with the raw code.
    await expect(announcer(page)).not.toContainText(/unrecognised-format|corrupt-file/);
    expect((await page.getByTestId("import-failure").innerText()).match(/unrecognised-format|corrupt-file/g)).toHaveLength(1);

    const truncated = Buffer.from(gp3(2, 1, 1).subarray(0, 120));
    await choose(page, { name: "cut.gp3", mimeType: "application/octet-stream", buffer: truncated });
    await expect(page.getByTestId("import-failure")).toContainText("corrupt-file");
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
  });

  test("h: a worker that never answers is killed at 10 s, a worker that dies is a failed import, the page stays responsive", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await choose(page, fixtureFile("bend-full")); // warm the worker module, then break the factory
    await page.evaluate(() => {
      const w = window as HookWindow & { __terminated?: number };
      w.__terminated = 0;
      const hook = w.__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      hook.workerFactory = () => ({
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage() {},
        terminate() {
          w.__terminated = (w.__terminated ?? 0) + 1;
        },
      });
    });
    const started = Date.now();
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    // While the hung worker runs the page answers and the controls respond.
    const probes: number[] = [];
    while (Date.now() - started < 9000) {
      const t = Date.now();
      expect(await page.evaluate(() => 1 + 1)).toBe(2);
      probes.push(Date.now() - t);
      await page.waitForTimeout(500);
    }
    expect(Math.max(...probes)).toBeLessThan(1000);
    const offset = page.getByRole("spinbutton", { name: "Latency offset (ms)" });
    await offset.fill("25");
    await expect(offset).toHaveValue("25");
    await expect(page.getByTestId("import-failure")).toBeVisible({ timeout: 5000 });
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(9500);
    expect(waited).toBeLessThan(13_000);
    await expect(page.getByTestId("import-failure")).toContainText("import-timeout");
    expect(await page.evaluate(() => (window as HookWindow & { __terminated?: number }).__terminated)).toBe(1);

    // A worker that throws.
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      hook.workerFactory = () => {
        const w: { onerror: ((e: unknown) => void) | null; [k: string]: unknown } = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          terminate() {},
          postMessage() {
            setTimeout(() => w.onerror?.({ message: "boom" }), 0);
          },
        };
        return w;
      };
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-failure")).toContainText("too-complex");
    await expect(page.getByTestId("import-failure")).toContainText(/worker died/i);
    expect(await page.evaluate(() => 1 + 1)).toBe(2);

    // The real worker works again afterwards.
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook !== undefined) delete hook.workerFactory;
    });
    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-report")).toBeVisible();
  });

  test("r: a prepared piece that passes the reply check but cannot be played is a failed prepare, not a blank page", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page);
    await choose(page, fixtureFile("bend-full")); // warm the worker module
    await expect(page.getByTestId("import-report")).toBeVisible();
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      // The real worker, with its prepare reply corrupted below the depth the host checks.
      hook.workerFactory = () => {
        const real = new Worker("/src/session/host/worker/importWorker.ts", { type: "module" });
        const w: { onmessage: ((e: { data: unknown }) => void) | null; [k: string]: unknown } = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          postMessage: (m: unknown, t?: Transferable[]) => real.postMessage(m, t ?? []),
          terminate: () => real.terminate(),
        };
        real.onmessage = (e: MessageEvent) => {
          const d = e.data as { type?: string; ok?: boolean; prepared?: { timeline: { events: unknown[] } } };
          if (d.type === "prepare" && d.ok === true && d.prepared !== undefined) d.prepared.timeline.events = [null];
          w.onmessage?.({ data: d });
        };
        return w;
      };
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-failure")).toContainText("prepare-failed", { timeout: 10_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible(); // the page is not blank
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
    expect(await page.evaluate(() => 1 + 1)).toBe(2);

    // The real worker works again afterwards, and the player comes back.
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook !== undefined) delete hook.workerFactory;
    });
    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(1, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test("j: Stop while playing leaves the transport paused at tick 0", async ({ page }) => {
    await openWith(page, "blues-12bar-bm");
    await page.getByRole("button", { name: "Play" }).click();
    await expect.poll(() => numberReadout(page, "tick"), { timeout: 5000 }).toBeGreaterThan(300);
    await page.getByRole("button", { name: "Stop" }).click();
    await expect.poll(() => readout(page, "state")).toBe("paused");
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
    await page.waitForTimeout(700);
    expect(await readout(page, "state")).toBe("paused");
    expect(await numberReadout(page, "tick")).toBe(0);
  });

  test("k: changing track on a two-track file changes the instrument and the neck, and the page never shows one piece with another's frame", async ({ page }) => {
    const errors = watchPageErrors(page);
    await open(page);
    await choose(page, TWO_TRACKS);
    await expect(page.locator('[data-field="strings"]').first()).toHaveText("6");
    await expect(neckStrings(page)).toHaveCount(6);
    await expect(page.locator('[data-field="tuning"]').first()).toHaveText("64 59 55 50 45 40");

    // Play, so the running frame has notes on the sixth string, then change track.
    await page.getByRole("button", { name: "Play" }).click();
    await expect.poll(async () => (await markers(page, "active")).length, { timeout: 5000 }).toBeGreaterThan(0);
    await page.evaluate(() => {
      const w = window as Window & { __bad?: string[] };
      w.__bad = [];
      new MutationObserver(() => {
        const neck = document.querySelector('[data-reference="neck"]');
        if (neck === null) return;
        const lines = neck.querySelectorAll("[data-string-line]").length;
        for (const m of neck.querySelectorAll("[data-marker]")) {
          const s = Number((m as unknown as { dataset: Record<string, string> }).dataset.string);
          if (s > lines) w.__bad?.push(`marker on string ${s} of a ${lines}-string neck`);
        }
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await page.getByRole("combobox", { name: "Track" }).selectOption({ label: "Bass, 4 strings" });
    await expect(page.locator('[data-field="strings"]').first()).toHaveText("4");
    await expect(page.locator('[data-field="tuning"]').first()).toHaveText("43 38 33 28");
    await expect(neckStrings(page)).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible(); // the new piece starts stopped
    await page.getByRole("button", { name: "Play" }).click();
    await expect.poll(async () => (await markers(page, "active")).length, { timeout: 5000 }).toBeGreaterThan(0);
    expect((await markers(page, "active")).every((m) => m.string >= 1 && m.string <= 4)).toBe(true);
    expect(await page.evaluate(() => (window as Window & { __bad?: string[] }).__bad)).toEqual([]);
    expect(errors).toEqual([]);

    // And back.
    await page.getByRole("combobox", { name: "Track" }).selectOption({ label: "Guitar, 6 strings (default)" });
    await expect(neckStrings(page)).toHaveCount(6);
    await expect(page.locator('[data-field="strings"]').first()).toHaveText("6");
    expect(errors).toEqual([]);
  });

  test("l: the player is a labelled group with a visible key hint, steps are announced, controls wait for a piece, loop inputs are checked", async ({ page }) => {
    await open(page);
    // No piece yet: loop, step and clicks are off; calibration and latency stay available.
    await expect(page.getByLabel("Loop", { exact: true })).toBeDisabled();
    await expect(page.getByRole("spinbutton", { name: "Loop from bar" })).toBeDisabled();
    await expect(page.getByRole("spinbutton", { name: "Loop to bar" })).toBeDisabled();
    await expect(page.getByLabel("Step mode")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Step back" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Step forward" })).toBeDisabled();
    await expect(page.getByLabel("Metronome clicks")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Start calibration" })).toBeEnabled();
    await expect(page.getByRole("spinbutton", { name: "Latency offset (ms)" })).toBeEnabled();
    // The deflection value is plain text, not a live region.
    const deflection = page.locator('[data-readout="deflection"]');
    expect(await deflection.evaluate((el) => el.tagName)).not.toBe("OUTPUT");
    await expect(deflection).not.toHaveAttribute("aria-live", /.+/);
    // The sample status is shown: the generated set, or the synthesized fallback.
    await expect(page.getByText(/^Samples: (generated set loaded|synthesized fallback)$/)).toBeVisible({ timeout: 10_000 });

    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    await expect(page.getByLabel("Loop", { exact: true })).toBeEnabled();
    await expect(page.getByLabel("Step mode")).toBeEnabled();
    await expect(page.getByLabel("Metronome clicks")).toBeEnabled();

    // The player: a group (not an application), focusable, with its key shortcuts and a visible hint.
    const player = group(page, "Player");
    await expect(player).toHaveAttribute("tabindex", "0");
    await expect(player).toHaveAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight");
    const hintId = await player.getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    const hint = page.locator(`[id="${hintId}"]`);
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText("In step mode, the Left and Right arrow keys step; the Step buttons do the same.");

    // Each step is announced as "Bar N, beat M", and the same announcement twice in a row is made twice.
    await page.getByLabel("Step mode").check();
    const status = announcer(page);
    await page.evaluate(() => {
      const w = window as Window & { __status?: string[] };
      w.__status = [];
      const node = document.querySelector('[role="status"]');
      if (node === null) throw new Error("no status region");
      new MutationObserver(() => w.__status?.push(node.textContent ?? "")).observe(node, { subtree: true, childList: true, characterData: true });
    });
    await page.getByRole("button", { name: "Step back" }).click(); // at the start: stays there
    await expect(status).toHaveText(/^Bar 1, beat 1$/);
    await page.getByRole("button", { name: "Step back" }).click();
    await expect.poll(() => page.evaluate(() => (window as Window & { __status?: string[] }).__status?.filter((t) => t === "Bar 1, beat 1").length)).toBe(2);
    await page.getByTestId("player").focus();
    await page.keyboard.press("ArrowRight");
    await expect(status).toHaveText(/^Bar \d+, beat \d+$/);
    await expect(status).not.toHaveText("Bar 1, beat 1");

    // The loop's "to bar" starts at 2 for a long piece, 1 for a one-bar piece, and follows the next piece.
    await expect(page.getByRole("spinbutton", { name: "Loop to bar" })).toHaveValue("2");
    await choose(page, ONE_BAR);
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    await expect(page.getByRole("spinbutton", { name: "Loop to bar" })).toHaveValue("1");
    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    await expect(page.getByRole("spinbutton", { name: "Loop to bar" })).toHaveValue("2");

    // A loop that ends before it starts is marked invalid, with a short message, and is not applied.
    const from = page.getByRole("spinbutton", { name: "Loop from bar" });
    const to = page.getByRole("spinbutton", { name: "Loop to bar" });
    await expect(from).not.toHaveAttribute("aria-invalid", "true");
    await from.fill("4");
    await to.fill("2");
    await expect(from).toHaveAttribute("aria-invalid", "true");
    await expect(to).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("The loop must start at or before its end bar.")).toBeVisible();
    await to.fill("6");
    await expect(from).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("The loop must start at or before its end bar.")).toHaveCount(0);
  });

  test("m: a file over the 20 MB cap is refused as file-too-large without the page reading it", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as Window & { __reads?: number };
      w.__reads = 0;
      const count = (proto: object, name: string): void => {
        const original = (proto as Record<string, unknown>)[name] as (...args: unknown[]) => unknown;
        (proto as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]) {
          w.__reads = (w.__reads ?? 0) + 1;
          return original.apply(this, args);
        };
      };
      for (const name of ["arrayBuffer", "text", "stream", "bytes"]) if (name in Blob.prototype) count(Blob.prototype, name);
      for (const name of ["readAsArrayBuffer", "readAsText", "readAsBinaryString", "readAsDataURL"]) count(FileReader.prototype, name);
    });
    await open(page);
    await page.locator('input[type="file"]').setInputFiles({ name: "huge.gp5", mimeType: "application/octet-stream", buffer: Buffer.alloc(25 * 1024 * 1024) });
    await expect(page.getByTestId("import-failure")).toContainText("file-too-large", { timeout: 1000 });
    expect(await page.evaluate(() => (window as Window & { __reads?: number }).__reads)).toBe(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
  });

  test("n: a file that cannot be read, or a fixture that cannot be loaded, is a read failure and nothing stays loaded", async ({ page }) => {
    const errors = watchPageErrors(page);
    await open(page);
    await choose(page, fixtureFile("blues-12bar-bm"));
    await page.evaluate(() => {
      Blob.prototype.arrayBuffer = () => Promise.reject(new Error("NotReadableError"));
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("bend-full"));
    const failure = page.getByTestId("import-failure");
    await expect(failure).toBeVisible();
    await expect(failure).toContainText(/could not be read/i);
    await expect(failure).not.toContainText("corrupt-file");
    await expect(page.getByTestId("import-report")).toHaveCount(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);

    // The built-in fixture: its module cannot be fetched.
    await page.route(/source\.atex/, (route) => route.abort());
    await page.getByRole("button", { name: "Load fixture" }).click();
    await expect(failure).toContainText(/could not be (read|loaded)/i);
    expect(errors).toEqual([]);
  });

  test("o: Tap by click and by Space counts once per tap, Finish gives a finite offset, focus moves with the panel, the result goes with the runtime", async ({ page }) => {
    await open(page);
    const start = page.getByRole("button", { name: "Start calibration" });
    await start.click();
    const tap = page.getByRole("button", { name: "Tap" });
    await expect(tap).toBeFocused();
    const flash = page.getByTestId("flash");
    await expect(flash).toHaveAttribute("aria-hidden", "true");
    await expect(flash).not.toHaveAttribute("role", /.+/);
    const count = page.locator('[data-field="cal-taps"]');
    expect(await count.evaluate((el) => el.tagName)).toBe("SPAN"); // not an <output>, which would announce every tap
    await expect(count).toHaveText("0");

    // The start of the next click: the flash goes off (the last one ended), then on.
    const onClick = async (): Promise<void> => {
      await expect.poll(async () => flash.getAttribute("data-on"), { timeout: 4000, intervals: [10] }).toBe("false");
      await expect.poll(async () => flash.getAttribute("data-on"), { timeout: 4000, intervals: [10] }).toBe("true");
    };
    for (let i = 0; i < 8; i++) {
      await onClick();
      if (i % 2 === 0) await tap.click();
      else {
        await page.keyboard.down("Space");
        await page.waitForTimeout(150); // held: the release must not tap again
        await page.keyboard.up("Space");
      }
      await expect(count).toHaveText(String(i + 1));
    }
    await page.waitForTimeout(200);
    await expect(count).toHaveText("8");
    await expect(announcer(page)).toContainText(/8 taps/);

    await page.getByRole("button", { name: "Finish calibration" }).click();
    const measured = Number((await page.locator('[data-field="cal-measured"]').innerText()).replace(/[^0-9.+-]/g, ""));
    expect(Number.isFinite(measured)).toBe(true);
    await expect(page.getByTestId("cal-result")).toBeFocused();

    // Cancel returns to Start.
    await start.click();
    await expect(page.getByRole("button", { name: "Tap" })).toBeFocused();
    await page.getByRole("button", { name: "Cancel calibration" }).click();
    await expect(page.getByRole("button", { name: "Start calibration" })).toBeFocused();

    // A result belongs to its runtime: loading a piece builds another one and drops it.
    await start.click();
    for (let i = 0; i < 8; i++) {
      await onClick();
      await page.getByRole("button", { name: "Tap" }).click();
    }
    await page.getByRole("button", { name: "Finish calibration" }).click();
    await expect(page.locator('[data-field="cal-measured"]')).toBeVisible();
    await choose(page, fixtureFile("bend-full"));
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    await expect(page.locator('[data-field="cal-measured"]')).toHaveCount(0);
  });

  test("p: a prepare that times out resets the page to 'the file must be reloaded'; the track select waits while preparing", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    await choose(page, fixtureFile("bend-full")); // warm the worker module
    await page.evaluate(() => {
      const hook = (window as HookWindow).__gtHarness;
      if (hook === undefined) throw new Error("no dev hook");
      const track = { id: "t0", name: "Guitar", strings: 6, tuning: [64, 59, 55, 50, 45, 40], capo: 0, isPercussion: false, noteCount: 4, confidence: { sequence: 1, timing: 1, articulation: 1 } };
      const report = {
        format: "alphatex",
        tracks: [track, { ...track, id: "t1", name: "Second" }],
        defaultTrackId: "t0",
        confidence: { sequence: 1, timing: 1, articulation: 1 },
        issues: [{ severity: "info", code: "bend-units-rescaled", message: "an issue" }],
      };
      hook.workerFactory = () => {
        const w: { onmessage: ((e: { data: unknown }) => void) | null; [k: string]: unknown } = {
          onmessage: null,
          onerror: null,
          onmessageerror: null,
          terminate() {},
          postMessage(m: unknown) {
            const request = m as { id: number; type: string };
            if (request.type === "import") setTimeout(() => w.onmessage?.({ data: { id: request.id, type: "import", ok: true, report, ms: 1 } }), 0);
            // a prepare is never answered
          },
        };
        return w;
      };
    });
    await page.locator('input[type="file"]').setInputFiles(fixtureFile("blues-12bar-bm"));
    await expect(page.getByTestId("import-report")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Track" })).toBeDisabled(); // preparing
    const failure = page.getByTestId("import-failure");
    await expect(failure).toBeVisible({ timeout: 15_000 });
    await expect(failure).toContainText(/file must be reloaded/i);
    await expect(failure).not.toContainText(/issue/i); // not the report's issue count
    expect((await failure.innerText()).match(/import-timeout/g)?.length ?? 0).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("import-report")).toHaveCount(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
  });

  test("q: a render error in the player shows a typed message and a reset button; the page works again after reset", async ({ page }) => {
    await openWith(page, "bend-full");
    // Make the runtime throw when the views next read it, then change something that re-renders them.
    await page.evaluate(() => {
      const runtime = (window as HookWindow).__gtHarness?.runtime() as unknown as { getSnapshot(): unknown } | undefined;
      if (runtime === undefined) throw new Error("no runtime");
      runtime.getSnapshot = () => {
        throw new Error("boom from the runtime");
      };
    });
    await page.getByRole("spinbutton", { name: /Deflection constant/ }).fill("0.6");
    const crash = page.getByTestId("render-error");
    await expect(crash).toBeVisible();
    await expect(crash).toContainText("render-error");
    await expect(crash).toContainText("boom from the runtime");
    await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible(); // the page is not blank
    await expect(page.locator('input[type="file"]')).toBeVisible();
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);

    await page.getByRole("button", { name: "Reset the page" }).click();
    await expect(crash).toHaveCount(0);
    await expect(page.getByText("No piece loaded.")).toBeVisible();
    await choose(page, fixtureFile("blues-12bar-bm"));
    await expect(page.locator('[data-reference="neck"]')).toBeVisible();
    await page.getByRole("button", { name: "Play" }).click();
    await expect.poll(() => numberReadout(page, "tick"), { timeout: 5000 }).toBeGreaterThan(200);
  });
});
