import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { HOSTILE_SHAPES, gp3, type HostileShape } from "./support/hostile";

/**
 * The import harness page in headless Chromium (WP-44): load a file through
 * the file input, the import report, the track picker, the player, every Gate
 * H switch, calibration, and the containment of untrusted files (the REAL
 * import worker, killed at 10 s). Node side only: it drives the page through
 * its labelled controls and `[data-*]` attributes.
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

/** What the dev build exposes on `window` for tests (src/harness, `import.meta.env.DEV` only). */
interface DevHook {
  workerFactory?: () => unknown;
  runtime(): { seek(target: { kind: "tick"; tick: number } | { kind: "bar"; bar: number }): void } | undefined;
  /** Taps once per calibration click k at click k + offsets[k] ms, through the Tap button's own code path. */
  tapOffsets(offsetsMs: number[]): void;
}
type HookWindow = Window & { __gtHarness?: DevHook };

const OUTCOME = '[data-testid="import-report"], [data-testid="import-failure"]';
const outcome = (page: Page): Locator => page.locator(OUTCOME).first();

/** Opens the page and waits for the harness. */
async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
}

/**
 * Chooses a file and waits for the import to end. The first load through the
 * Vite dev server may reload the page once it discovers the worker's
 * dependencies; the choice is then made again.
 */
async function choose(page: Page, file: UploadFile, timeout = 30_000): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    let navigated = false;
    const onNav = (): void => {
      navigated = true;
    };
    page.on("framenavigated", onNav);
    try {
      await page.locator('input[type="file"]').setInputFiles(file);
      await outcome(page).waitFor({ timeout });
      return;
    } catch (error) {
      if (!navigated || attempt >= 3) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
    } finally {
      page.off("framenavigated", onNav);
    }
  }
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
}

const markers = (page: Page, kind: string): Promise<Marker[]> =>
  page.$$eval(`[data-reference="neck"] [data-marker][data-kind="${kind}"]`, (els) =>
    els.map((e) => {
      const d = (e as unknown as { dataset: Record<string, string> }).dataset;
      return { key: d.key ?? "", color: d.colorKey ?? "", cx: Number(d.cx), cy: Number(d.cy), string: Number(d.string) };
    }),
  );

const group = (page: Page, name: string): Locator => page.getByRole("group", { name, exact: true });

async function seek(page: Page, target: { kind: "tick"; tick: number } | { kind: "bar"; bar: number }): Promise<void> {
  await page.evaluate((t) => {
    const hook = (window as HookWindow).__gtHarness;
    hook?.runtime()?.seek(t);
  }, target);
  await page.waitForTimeout(150);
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

    // Lookahead, at the start of the piece.
    await page.getByRole("button", { name: "Stop" }).click();
    await seek(page, { kind: "tick", tick: 0 });
    await group(page, "Lookahead").getByLabel("off").check();
    expect(await markers(page, "upcoming")).toHaveLength(0);
    await group(page, "Lookahead").getByLabel("next").check();
    const next = (await markers(page, "upcoming")).length;
    expect(next).toBeGreaterThan(0);
    await group(page, "Lookahead").getByLabel("bar").check();
    expect((await markers(page, "upcoming")).length).toBeGreaterThan(next);

    // Camera.
    await group(page, "Camera").getByLabel("full").check();
    const full = await page.locator('[data-reference="neck"] [data-fret-wire]').count();
    await group(page, "Camera").getByLabel("follow").check();
    const follow = await page.locator('[data-reference="neck"] [data-fret-wire]').count();
    expect(full).toBeGreaterThanOrEqual(follow);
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

  test("e: calibration measures the injected offset and Apply sets the latency offset", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Start calibration" }).click();
    await expect(page.getByRole("button", { name: "Tap" })).toBeVisible();
    await expect.poll(async () => page.getByTestId("flash").getAttribute("data-on"), { timeout: 4000, intervals: [10] }).toBe("true");
    await page.waitForTimeout(5500); // let eight clicks sound
    await page.evaluate(() => (window as HookWindow).__gtHarness?.tapOffsets([38, 40, 42, 40, 41, 39, 40, 40]));
    await page.getByRole("button", { name: "Finish calibration" }).click();
    const measured = Number((await page.locator('[data-field="cal-measured"]').innerText()).replace(/[^0-9.+-]/g, ""));
    expect(Math.abs(measured - 40)).toBeLessThanOrEqual(5);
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

  test("g: a corrupt or unrecognised file shows a typed failure and nothing is added", async ({ page }) => {
    await open(page);
    await choose(page, fixtureFile("blues-12bar-bm")); // something is loaded first
    const random = Buffer.alloc(2000);
    for (let i = 0; i < random.length; i++) random[i] = (i * 2654435761) >>> 24;
    await choose(page, { name: "junk.bin", mimeType: "application/octet-stream", buffer: random });
    await expect(page.getByTestId("import-failure")).toContainText(/unrecognised-format|corrupt-file/);
    await expect(page.getByTestId("import-report")).toHaveCount(0);
    await expect(page.locator('[data-reference="neck"]')).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Track" })).toHaveCount(0);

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

  test("i: hostile shapes through the real worker: the page survives every one (table in e2e/results/hostile-shapes.md)", async ({ browser }) => {
    test.setTimeout(900_000);
    interface Row {
      id: string;
      group: string;
      description: string;
      bytes: number;
      outcome: string;
      wallMs: number;
      workerMs: string;
      /** What happened after an accepted import: the default track prepared and handed to the player. */
      play: string;
      survived: boolean;
      maxProbeMs: number;
      heapBefore: string;
      heapAfter: string;
      /** RSS of every process below this test worker (the browser, its renderers and the import worker's), MB. */
      rssBefore: number;
      rssPeak: number;
    }
    const rows: Row[] = [];
    /** Sum of RSS over the processes descended from this test worker, MB (macOS and Linux `ps`). */
    const treeRssMb = (): number => {
      try {
        const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" })
          .trim()
          .split("\n")
          .map((l) => l.trim().split(/\s+/).map(Number) as [number, number, number]);
        const mine = new Set<number>([process.pid]);
        for (let grew = true; grew; ) {
          grew = false;
          for (const [pid, ppid] of rows) {
            if (!mine.has(pid) && mine.has(ppid)) {
              mine.add(pid);
              grew = true;
            }
          }
        }
        return Math.round(rows.filter(([pid]) => pid !== process.pid && mine.has(pid)).reduce((s, [, , rss]) => s + rss, 0) / 1024);
      } catch {
        return 0;
      }
    };
    const heapMb = (page: Page): Promise<string> =>
      page
        .evaluate(() => {
          const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
          return m === undefined ? "n/a" : (m.usedJSHeapSize / (1024 * 1024)).toFixed(1);
        })
        .catch(() => "n/a");

    // Warm the dev server (worker dependencies) once, unmeasured.
    {
      const warm = await browser.newPage();
      await open(warm);
      await choose(warm, fixtureFile("bend-full"));
      await warm.close();
    }

    const pages: Page[] = [];
    const progress = process.env.GT_HOSTILE_PROGRESS;
    const log = (line: string): void => {
      if (progress !== undefined) appendFileSync(progress, `${new Date().toISOString()} ${line}\n`);
    };

    const measure = async (shape: HostileShape): Promise<Row> => {
      const buffer = Buffer.from(shape.build());
      const page = await browser.newPage();
      pages.push(page);
      log(`${shape.id} start, ${buffer.length} bytes`);
      let crashed = false;
      page.on("crash", () => {
        crashed = true;
        log(`${shape.id} PAGE CRASH`);
      });
      page.on("console", (m) => log(`${shape.id} console.${m.type()}: ${m.text().slice(0, 200)}`));
      page.on("pageerror", (e) => log(`${shape.id} pageerror: ${e.message.slice(0, 200)}`));
      page.on("worker", (w) => {
        log(`${shape.id} worker created`);
        w.on("close", () => log(`${shape.id} worker closed`));
      });
      await open(page);
      const heapBefore = await heapMb(page);
      log(`${shape.id} page open, heap ${heapBefore} MB`);
      const rssBefore = treeRssMb();
      let rssPeak = rssBefore;
      const sampler = setInterval(() => {
        rssPeak = Math.max(rssPeak, treeRssMb());
      }, 250);
      let maxProbeMs = 0;
      let probing = true;
      const probe = (async () => {
        while (probing && !crashed) {
          const t = Date.now();
          await Promise.race([page.evaluate(() => 1 + 1), new Promise((r) => setTimeout(r, 15_000))]).catch(() => undefined);
          maxProbeMs = Math.max(maxProbeMs, Date.now() - t);
          await new Promise((r) => setTimeout(r, 100));
        }
      })();
      const t0 = Date.now();
      let text: string;
      let workerMs = "n/a";
      try {
        await page.locator('input[type="file"]').setInputFiles({ name: shape.filename, mimeType: "application/octet-stream", buffer });
        log(`${shape.id} file chosen`);
        if (progress !== undefined) {
          setTimeout(() => {
            void page
              .evaluate(() => `${document.visibilityState} | ${document.body.innerText.slice(0, 400).replace(/\n/g, " ")}`)
              .then((t) => log(`${shape.id} +15 s page: ${t}`))
              .catch(() => log(`${shape.id} +15 s page: evaluate failed`));
          }, 15_000);
        }
        await outcome(page).waitFor({ timeout: 30_000 });
        const failure = page.getByTestId("import-failure");
        if ((await failure.count()) > 0) {
          const t = await failure.innerText();
          text = /import-timeout|too-complex|corrupt-file|file-too-large|unrecognised-format|unsupported-format|no-tracks/.exec(t)?.[0] ?? t.trim();
          if (/worker died/i.test(t)) text += " (worker died)";
        } else text = "ok";
        workerMs = text === "ok" ? (await page.getByTestId("import-ms").innerText({ timeout: 5000 }).catch(() => "n/a")).trim() : "n/a";
      } catch (error) {
        text = `no outcome: ${String(error).split("\n")[0]}`;
      }
      const wallMs = Date.now() - t0;
      log(`${shape.id} outcome ${text} after ${wallMs} ms`);
      // An accepted file then has its default track prepared (in the worker) and handed to the player:
      // wait for the neck or a failure, so the main thread's share of the work is probed too.
      let play = "n/a";
      if (text === "ok") {
        const t1 = Date.now();
        const none = page.getByText("The file has no playable track.");
        const ready = await page
          .locator('[data-reference="neck"], [data-testid="import-failure"]')
          .or(none)
          .first()
          .waitFor({ timeout: 25_000 })
          .then(() => true)
          .catch(() => false);
        const failed = ready && (await page.getByTestId("import-failure").count().catch(() => 0)) > 0;
        const unplayable = ready && (await none.count().catch(() => 0)) > 0;
        play = !ready
          ? "not ready after 25 s"
          : failed
            ? `prepare failed after ${Date.now() - t1} ms`
            : unplayable
              ? "no playable track (percussion only)"
              : `player ready after ${Date.now() - t1} ms`;
        if (ready && !failed && !unplayable) await page.waitForTimeout(1500); // let the frame loop run on the piece
      }
      log(`${shape.id} play ${play}`);
      probing = false;
      await probe;
      const answered = await Promise.race([page.evaluate(() => 1 + 1).then((v) => v === 2), new Promise<boolean>((r) => setTimeout(() => r(false), 1000))]).catch(() => false);
      const heapAfter = await heapMb(page);
      clearInterval(sampler);
      rssPeak = Math.max(rssPeak, treeRssMb());
      log(`${shape.id} done, answered ${String(answered)}, max probe ${maxProbeMs} ms, rss ${rssBefore} to ${rssPeak} MB`);
      return {
        id: shape.id,
        group: shape.group,
        description: shape.description,
        bytes: buffer.length,
        outcome: text,
        wallMs,
        workerMs,
        play,
        survived: answered && !crashed,
        maxProbeMs,
        heapBefore,
        heapAfter,
        rssBefore,
        rssPeak,
      };
    };

    for (const shape of HOSTILE_SHAPES) {
      // A shape that wedges the page must not wedge the run: cap it, record it, move on.
      const wedged = new Promise<Row>((resolve) =>
        setTimeout(
          () =>
            resolve({
              id: shape.id,
              group: shape.group,
              description: shape.description,
              bytes: 0,
              outcome: "PAGE WEDGED (no result within 120 s)",
              wallMs: 120_000,
              workerMs: "n/a",
              play: "n/a",
              survived: false,
              maxProbeMs: 120_000,
              heapBefore: "n/a",
              heapAfter: "n/a",
              rssBefore: 0,
              rssPeak: 0,
            }),
          120_000,
        ),
      );
      rows.push(await Promise.race([measure(shape), wedged]));
      log(`${shape.id} recorded`);
      for (const p of pages.splice(0)) void p.close().catch(() => undefined);
    }

    const lines = [
      "# Hostile shapes through the harness worker",
      "",
      "Generated by `e2e/harness.spec.ts` test i (headless Chromium, Vite dev server, the real import worker, 10 s kill). Do not edit.",
      "",
      "| Shape | Group | Description | Bytes | Outcome | Wall ms (file chosen to outcome shown) | Worker ms | After an accepted import | Page survived | Max main-thread probe ms | Page JS heap MB before | after | Browser RSS MB before | peak |",
      "| --- | --- | --- | ---: | --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
      ...rows.map(
        (r) =>
          `| ${r.id} | ${r.group} | ${r.description} | ${r.bytes} | ${r.outcome} | ${r.wallMs} | ${r.workerMs} | ${r.play} | ${r.survived ? "yes" : "NO"} | ${r.maxProbeMs} | ${r.heapBefore} | ${r.heapAfter} | ${r.rssBefore} | ${r.rssPeak} |`,
      ),
      "",
      "The page JS heap is the main thread's `performance.memory.usedJSHeapSize` (Chromium coarsens it); the worker's own heap is not observable from the page.",
      "Browser RSS is the sum of the resident set of every process below the test worker (the browser, its renderers, and so the import worker's memory), sampled every 250 ms with `ps`: it is the measure of what a hostile file costs the machine.",
      "",
    ];
    const dir = fileURLToPath(new URL("./results/", import.meta.url));
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}hostile-shapes.md`, lines.join("\n"));
    console.log(lines.join("\n"));

    for (const r of rows) {
      expect(r.survived, `${r.id}: the page survives`).toBe(true);
      expect(r.maxProbeMs, `${r.id}: the main thread never stalls for a second`).toBeLessThan(1000);
      expect(r.outcome, `${r.id}: an outcome was shown`).not.toMatch(/^no outcome/);
      if (r.group === "refused") {
        expect(r.outcome, `${r.id}: refused with a typed failure`).toMatch(/^(too-complex|corrupt-file|file-too-large|unrecognised-format|unsupported-format|no-tracks|import-timeout)/);
      }
    }
  });
});
