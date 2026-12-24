import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { HOSTILE_SHAPES, gp3, type HostileShape } from "./support/hostile";

/**
 * Hostile files through the real import worker in headless Chromium (WP-44,
 * the owner's rule: "Run importScore in a dedicated Web Worker with a
 * wall-clock kill (10 s) ... Browsers have no per-worker heap limit, so
 * measure the worst shapes ... in headless Chromium through the harness.
 * Report whether the page survives each one").
 *
 * What is measured per shape, and how:
 * - Main thread: a `longtask` PerformanceObserver and a requestAnimationFrame
 *   gap recorder, installed before the page loads (addInitScript). The window
 *   is the file being chosen to the settled outcome plus 2 s (a refused file:
 *   the failure is shown; an accepted file: the player is ready, or the
 *   prepare failed, or there is no playable track). While a playable piece
 *   plays (3 s) the same recorder gives the longest rAF gap and the fps
 *   readout is sampled every 250 ms.
 * - Liveness: a CDP `evaluate(1 + 1)` loop (a round trip, not main-thread
 *   work: the long-task and rAF figures are the main-thread measures).
 * - Memory: the JS heap of the page (`performance.memory`, exact because the
 *   chromium project launches with --enable-precise-memory-info) and the
 *   resident set of every process below the test worker, sampled
 *   asynchronously: before, at peak, and about 2 s after the outcome.
 *
 * The table is written to the test's own output path (and attached); the
 * tracked e2e/results/hostile-shapes.md is rewritten only when
 * GT_UPDATE_RESULTS=1. Each shape's row is also saved under the project's
 * output dir, because Playwright restarts the worker after a failed test and
 * the table is built from the saved rows.
 *
 * The fast-allocation worker (last test) is a measurement, never an assertion.
 * It stops allocating at GT_ALLOC_CEILING_MB (default 6144) and a watchdog
 * closes the page if the process tree passes ceiling + 2 GB, so the machine is
 * not put at risk; a crash below the ceiling is a result, a run that reaches
 * the ceiling says so.
 */

/** One shape's expected outcome: refused with exactly this code, or accepted (and playable or not). */
type Expectation = { refused: string } | { accepted: true; playable: boolean | "slow" };

/**
 * Every shape the table must hold, in order, with what the importer is meant
 * to do with it (packages/importers `importScore` TSDoc and the review 5 and 6
 * gate reports). `playable` is whether the file has a default track to play.
 */
const EXPECTED: ReadonlyArray<readonly [string, Expectation]> = [
  ["R5-H1", { refused: "too-complex" }],
  ["R5-H2", { refused: "too-complex" }],
  ["R5-H3", { refused: "too-complex" }],
  ["R5-H4a", { refused: "too-complex" }],
  ["R5-H4b", { refused: "too-complex" }],
  ["R5-L4", { refused: "too-complex" }],
  ["R5-L1", { refused: "too-complex" }],
  ["R6-ZIP-FLAT", { refused: "too-complex" }],
  ["R6-ZIP-NEST", { refused: "corrupt-file" }],
  ["R6-GPX-BCFS", { refused: "too-complex" }],
  ["R6-GPX-BCFZ", { refused: "corrupt-file" }],
  ["ATEX-OVER", { refused: "file-too-large" }],
  ["R6-L1", { accepted: true, playable: true }],
  ["R5-L2", { accepted: true, playable: true }],
  ["R5-L3", { accepted: true, playable: true }],
  ["R6-MEM1", { accepted: true, playable: true }],
  ["R6-MEM2", { accepted: true, playable: false }],
  ["R6-MEM3", { accepted: true, playable: true }],
  ["R6-GP7-BEATS", { accepted: true, playable: true }],
  ["R6-GP7-LYRICS", { accepted: true, playable: true }],
  ["R4-MX64", { accepted: true, playable: true }],
  ["ATEX-CAP", { accepted: true, playable: true }],
  ["DENSE-MX", { accepted: true, playable: true }],
  ["DENSE-GP3", { accepted: true, playable: true }],
];

/**
 * A refused file must show its typed failure within this long of being chosen.
 * Measured: the refusals took 83 to 1,294 ms with the machine at load 6 to 9;
 * the slowest is the 20 MiB BCFZ container that alphaTab reads before it is
 * refused (1.1 s in Node), then the 16 M-character GPIFs (0.8 s). 4 s is three
 * times the slowest and below the importer's own 5 s time budget.
 */
const REFUSED_WALL_CAP_MS = 4000;
/** The importer's own refusals must never hold the main thread this long (no long task above it). */
const MAIN_THREAD_CAP_MS = 1000;
/** A shape that has not produced a result by now is recorded as wedged, and the run moves on. */
const WEDGE_CAP_MS = 150_000;
/** The worker's kill, ms (IMPORT_TIMEOUT_MS of src/session/host/importHost.ts, the owner's 10 s). */
const KILL_MS = 10_000;

const ALLOC_CEILING_MB = Number(process.env.GT_ALLOC_CEILING_MB ?? 6144);
/** The watchdog closes the page when the process tree passes the ceiling by this much. */
const ALLOC_WATCHDOG_MARGIN_MB = 2000;

const OUTCOME = '[data-testid="import-report"], [data-testid="import-failure"]';
const NECK = '[data-reference="neck"]';
const FAILURE_CODES = /import-timeout|too-complex|corrupt-file|file-too-large|unrecognised-format|unsupported-format|no-tracks/;

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Page-side probe

interface ProbeStats {
  maxLongMs: number;
  longCount: number;
  maxGapMs: number;
  frames: number;
}
interface ProbeWindow {
  __gtProbe?: { stats(t0: number, t1: number): ProbeStats };
  __gtHarness?: { workerFactory?: () => unknown };
}

/** Installed before the page loads: every frame time and every long task, queried by window. */
function installProbe(): void {
  const frames: number[] = [];
  const longtasks: [number, number][] = [];
  let observer: PerformanceObserver | undefined;
  const onFrame = (t: number): void => {
    frames.push(t);
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longtasks.push([e.startTime, e.duration]);
    });
    observer.observe({ type: "longtask", buffered: true });
  } catch {
    observer = undefined;
  }
  (window as unknown as ProbeWindow).__gtProbe = {
    stats(t0, t1) {
      if (observer !== undefined) for (const e of observer.takeRecords()) longtasks.push([e.startTime, e.duration]);
      let maxLongMs = 0;
      let longCount = 0;
      for (const [start, duration] of longtasks) {
        if (start + duration >= t0 && start <= t1) {
          longCount++;
          maxLongMs = Math.max(maxLongMs, duration);
        }
      }
      let maxGapMs = 0;
      let inWindow = 0;
      let prev = -1;
      for (const f of frames) {
        if (f < t0) {
          prev = f;
          continue;
        }
        if (f > t1) break;
        inWindow++;
        if (prev >= 0) maxGapMs = Math.max(maxGapMs, f - prev);
        prev = f;
      }
      // No frame since `prev`: the gap still open at the end of the window counts.
      maxGapMs = Math.max(maxGapMs, t1 - (prev >= 0 ? prev : t0));
      return { maxLongMs, longCount, maxGapMs, frames: inWindow };
    },
  };
}

const now = (page: Page): Promise<number> => page.evaluate(() => performance.now());
const probeStats = (page: Page, t0: number, t1: number): Promise<ProbeStats | null> =>
  page.evaluate((w) => (window as unknown as ProbeWindow).__gtProbe?.stats(w.t0, w.t1) ?? null, { t0, t1 }).catch(() => null);

const heapMb = (page: Page): Promise<string> =>
  page
    .evaluate(() => {
      const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      return m === undefined ? "n/a" : (m.usedJSHeapSize / (1024 * 1024)).toFixed(1);
    })
    .catch(() => "n/a");

// ---------------------------------------------------------------------------
// Node-side sampling

/** Sum of the resident set of every process below this test worker, MB (macOS and Linux `ps`), 0 when `ps` fails. */
async function treeRssMb(): Promise<number> {
  try {
    const { stdout } = await execFileAsync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const rows = stdout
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
}

interface Sampler {
  peak(): number;
  stop(): void;
}

/** Samples `treeRssMb` back to back (never two `ps` at once) until stopped. */
function startRssSampler(onSample?: (mb: number) => void): Sampler {
  let peak = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async (): Promise<void> => {
    if (stopped) return;
    const mb = await treeRssMb();
    peak = Math.max(peak, mb);
    onSample?.(mb);
    if (!stopped) timer = setTimeout(() => void tick(), 300);
  };
  void tick();
  return {
    peak: () => peak,
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

/** A liveness loop: CDP `evaluate(1 + 1)` round trips until stopped; the longest one is the figure. */
function startLiveness(page: Page, isCrashed: () => boolean): { max(): number; stop(): Promise<void> } {
  let maxMs = 0;
  let running = true;
  const loop = (async () => {
    while (running && !isCrashed()) {
      const t = Date.now();
      await Promise.race([page.evaluate(() => 1 + 1), new Promise((r) => setTimeout(r, 15_000))]).catch(() => undefined);
      maxMs = Math.max(maxMs, Date.now() - t);
      await new Promise((r) => setTimeout(r, 100));
    }
  })();
  return {
    max: () => maxMs,
    async stop() {
      running = false;
      await loop;
    },
  };
}

const answers = (page: Page): Promise<boolean> =>
  Promise.race([page.evaluate(() => 1 + 1).then((v) => v === 2), new Promise<boolean>((r) => setTimeout(() => r(false), 2000))]).catch(() => false);

const headingVisible = (page: Page): Promise<boolean> =>
  Promise.race([page.getByRole("heading", { level: 2, name: "Import harness" }).isVisible(), new Promise<boolean>((r) => setTimeout(() => r(false), 3000))]).catch(() => false);

/** How many blob workers the browser has as DevTools targets right now (a terminated worker is no longer one). */
async function blobWorkerTargets(browser: Browser): Promise<number> {
  const session = await browser.newBrowserCDPSession();
  try {
    const { targetInfos } = await session.send("Target.getTargets");
    return targetInfos.filter((t) => t.type === "worker" && t.url.startsWith("blob:")).length;
  } finally {
    await session.detach().catch(() => undefined);
  }
}

/** Closes a context without ever hanging the test on a wedged renderer. */
async function closeSoft(context: BrowserContext): Promise<void> {
  await Promise.race([context.close().catch(() => undefined), new Promise((r) => setTimeout(r, 10_000))]);
}

// ---------------------------------------------------------------------------
// Rows and the table

interface Row {
  id: string;
  group: string;
  description: string;
  bytes: number;
  expected: string;
  outcome: string;
  /** File chosen to the outcome shown, ms. */
  wallMs: number;
  workerMs: string;
  /** What happened after an accepted import: the default track prepared and handed to the player. */
  after: string;
  ready: boolean;
  crashed: boolean;
  survived: boolean;
  pageErrors: string[];
  maxLongTaskMs: number;
  longTasks: number;
  maxRafGapMs: number;
  frames: number;
  maxProbeMs: number;
  heapBefore: string;
  heapAfter: string;
  rssBefore: number;
  rssPeak: number;
  rssAfter: number;
  /** While playing: mean and lowest fps readout over 3 s, and the longest rAF gap. */
  playing: string;
}

interface KillRow {
  id: string;
  description: string;
  fields: [string, string][];
}

/** Saved rows live under the OS temp dir, keyed by the runner process: another Playwright run in this checkout cleans test-results/ and would delete them. */
const rowsDir = (testInfo: TestInfo): string => `${tmpdir()}/gt-hostile-rows-${process.ppid}-${testInfo.project.name}`;

function saveRow(testInfo: TestInfo, name: string, value: Row | KillRow): void {
  mkdirSync(rowsDir(testInfo), { recursive: true });
  writeFileSync(`${rowsDir(testInfo)}/${name}.json`, JSON.stringify(value));
}

const loadRow = <T>(testInfo: TestInfo, name: string): T | undefined => {
  const file = `${rowsDir(testInfo)}/${name}.json`;
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : undefined;
};

const uptime = async (): Promise<string> => (await execFileAsync("uptime").then((r) => r.stdout.trim()).catch(() => "n/a")).replace(/\s+/g, " ");

function renderTable(rows: readonly Row[], kills: readonly KillRow[], header: { startUptime: string; endUptime: string; browser: string; ceiling: number }): string {
  const cell = (s: string): string => s.replaceAll("|", "/");
  return [
    "# Hostile shapes through the harness worker",
    "",
    "Generated by `e2e/hostile.spec.ts` (headless Chromium with `--enable-precise-memory-info`, Vite dev server, the real import worker, 10 s kill). Refresh with `GT_UPDATE_RESULTS=1`; do not edit.",
    "",
    `- Browser: ${header.browser}`,
    `- Machine load at start: \`${header.startUptime}\``,
    `- Machine load at end: \`${header.endUptime}\``,
    "",
    "| Shape | Group | Description | Bytes | Expected | Outcome | Wall ms | Worker ms | After an accepted import | Page survived | Longest long task ms (count) | Longest rAF gap ms | Longest CDP round trip ms | JS heap MB before | after | Browser RSS MB before | peak | 2 s after | While playing: fps mean (min), longest rAF gap |",
    "| --- | --- | --- | ---: | --- | --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.group} | ${cell(r.description)} | ${r.bytes} | ${r.expected} | ${r.outcome} | ${r.wallMs} | ${r.workerMs} | ${cell(r.after)} | ${r.survived ? "yes" : "NO"}${r.crashed ? " (page crashed)" : ""}${r.pageErrors.length > 0 ? ` (${r.pageErrors.length} pageerror)` : ""} | ${r.maxLongTaskMs} (${r.longTasks}) | ${r.maxRafGapMs} | ${r.maxProbeMs} | ${r.heapBefore} | ${r.heapAfter} | ${r.rssBefore} | ${r.rssPeak} | ${r.rssAfter} | ${r.playing} |`,
    ),
    "",
    "**Wall ms**: the file chosen (a real file on disk, chosen by path) to the outcome shown. **Longest long task**, **longest rAF gap**: main thread, from the file chosen to the settled outcome plus 2 s (an accepted file settles when the player is ready, the prepare failed or there is no playable track), so the second request (prepare, structured clone, React render) is inside it; a gap of 17 ms is one frame. **Longest CDP round trip**: `evaluate(1 + 1)` over the DevTools protocol, a liveness check and not a main-thread measure. **JS heap**: the page's `performance.memory.usedJSHeapSize` (precise); the worker's own heap is not observable from the page. **Browser RSS**: sum of the resident set of every process below the test worker (the browser, its renderers, and so the import worker's memory), sampled back to back with `ps`; \"2 s after\" is one sample 2 s after the settled outcome (whether the worker of a refused import still holds its heap by then depends on the host). `ps` RSS leaves out compressed memory: a lower bound.",
    "",
    "## Kill and memory tests",
    "",
    ...kills.flatMap((k) => [`### ${k.id}: ${k.description}`, "", ...k.fields.map(([name, value]) => `- ${name}: ${value}`), ""]),
    `The fast-allocation worker stops at ${header.ceiling} MB, a safety ceiling for the machine; see the test.`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Opening the page

async function open(page: Page): Promise<void> {
  await page.goto("/#/harness");
  await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
}

/** The shape as a real file on disk, chosen by path: Playwright decodes an in-memory buffer in the page, on its main thread, which would be counted against the harness. */
const stage = (shape: { filename: string }, buffer: Buffer): string => {
  const dir = `${tmpdir()}/gt-hostile-files-${process.ppid}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${shape.filename}`, buffer);
  return `${dir}/${shape.filename}`;
};

/**
 * Warms the Vite dev server (the first load discovers the worker's dependencies
 * and may reload the page), unmeasured, so no shape pays for it.
 */
async function warm(browser: Browser): Promise<void> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    for (let attempt = 0; ; attempt++) {
      try {
        await open(page);
        await page.locator('input[type="file"]').setInputFiles({ name: "warm.gp3", mimeType: "application/octet-stream", buffer: Buffer.from(gp3(2, 1, 1)) });
        await page.locator(`${NECK}, [data-testid="import-failure"]`).first().waitFor({ timeout: 30_000 });
        return;
      } catch (error) {
        if (attempt >= 3) throw error;
        await page.waitForLoadState("load").catch(() => undefined);
      }
    }
  } finally {
    await closeSoft(context);
  }
}

// ---------------------------------------------------------------------------
// One shape

const progress = process.env.GT_HOSTILE_PROGRESS;
const log = (line: string): void => {
  if (progress !== undefined) writeFileSync(progress, `${new Date().toISOString()} ${line}\n`, { flag: "a" });
};

/** Builds the row of a shape that wedged the page or the run. */
const wedgedRow = (shape: HostileShape, expected: string): Row => ({
  id: shape.id,
  group: shape.group,
  description: shape.description,
  bytes: 0,
  expected,
  outcome: `PAGE WEDGED (no result within ${WEDGE_CAP_MS / 1000} s)`,
  wallMs: WEDGE_CAP_MS,
  workerMs: "n/a",
  after: "n/a",
  ready: false,
  crashed: false,
  survived: false,
  pageErrors: [],
  maxLongTaskMs: WEDGE_CAP_MS,
  longTasks: 0,
  maxRafGapMs: WEDGE_CAP_MS,
  frames: 0,
  maxProbeMs: WEDGE_CAP_MS,
  heapBefore: "n/a",
  heapAfter: "n/a",
  rssBefore: 0,
  rssPeak: 0,
  rssAfter: 0,
  playing: "n/a",
});

async function measureShape(browser: Browser, shape: HostileShape, expected: string): Promise<Row> {
  let wedgeTimer: ReturnType<typeof setTimeout> | undefined;
  const wedged = new Promise<Row>((resolve) => {
    wedgeTimer = setTimeout(() => resolve(wedgedRow(shape, expected)), WEDGE_CAP_MS);
  });
  try {
    return await Promise.race([runShape(browser, shape, expected), wedged]);
  } finally {
    if (wedgeTimer !== undefined) clearTimeout(wedgeTimer);
  }
}

async function runShape(browser: Browser, shape: HostileShape, expected: string): Promise<Row> {
  const buffer = Buffer.from(shape.build());
  const staged = stage(shape, buffer);
  const context = await browser.newContext();
  await context.addInitScript(installProbe);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  let crashed = false;
  page.on("crash", () => {
    crashed = true;
    log(`${shape.id} PAGE CRASH`);
  });
  page.on("pageerror", (e) => {
    pageErrors.push(e.message.slice(0, 200));
    log(`${shape.id} pageerror: ${e.message.slice(0, 200)}`);
  });
  page.on("worker", (w) => {
    log(`${shape.id} worker created`);
    w.on("close", () => log(`${shape.id} worker closed`));
  });
  log(`${shape.id} start, ${buffer.length} bytes`);

  let sampler: Sampler | undefined;
  let liveness: ReturnType<typeof startLiveness> | undefined;
  const row: Row = { ...wedgedRow(shape, expected), bytes: buffer.length, outcome: "no outcome", wallMs: 0, maxLongTaskMs: 0, maxRafGapMs: 0, maxProbeMs: 0 };
  try {
    await open(page);
    row.heapBefore = await heapMb(page);
    row.rssBefore = await treeRssMb();
    sampler = startRssSampler();
    liveness = startLiveness(page, () => crashed);

    const t0 = await now(page);
    const wall0 = Date.now();
    try {
      await page.locator('input[type="file"]').setInputFiles(staged);
      log(`${shape.id} file chosen`);
      await page.locator(OUTCOME).first().waitFor({ timeout: 30_000 });
      row.wallMs = Date.now() - wall0;
      const failure = page.getByTestId("import-failure");
      if ((await failure.count()) > 0) {
        const text = await failure.innerText();
        row.outcome = FAILURE_CODES.exec(text)?.[0] ?? text.trim().slice(0, 80);
        if (/worker died/i.test(text)) row.outcome += " (worker died)";
      } else row.outcome = "ok";
      row.workerMs = row.outcome === "ok" ? (await page.getByTestId("import-ms").innerText({ timeout: 5000 }).catch(() => "n/a")).trim() : "n/a";
    } catch (error) {
      row.wallMs = Date.now() - wall0;
      row.outcome = `no outcome: ${String(error).split("\n")[0]}`;
    }
    log(`${shape.id} outcome ${row.outcome} after ${row.wallMs} ms`);

    if (row.outcome === "ok") {
      // The default track is prepared (in the worker) and handed to the player: the neck, or a failure, or no playable track.
      const t1 = Date.now();
      const none = page.getByText("The file has no playable track.");
      const settled = await page
        .locator(`${NECK}, [data-testid="import-failure"]`)
        .or(none)
        .first()
        .waitFor({ timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      const failed = settled && (await page.getByTestId("import-failure").count().catch(() => 0)) > 0;
      const unplayable = settled && (await none.count().catch(() => 0)) > 0;
      row.ready = settled && !failed && !unplayable;
      const code = failed ? (FAILURE_CODES.exec(await page.getByTestId("import-failure").innerText().catch(() => "")) ?? ["prepare-failed"])[0] : "";
      row.after = !settled ? "not settled after 30 s" : failed ? `prepare failed (${code}) after ${Date.now() - t1} ms` : unplayable ? "no playable track" : `player ready after ${Date.now() - t1} ms`;
    }
    log(`${shape.id} after: ${row.after}`);

    await page.waitForTimeout(2000);
    const t1 = await now(page).catch(() => -1);
    const stats = t1 >= 0 ? await probeStats(page, t0, t1) : null;
    if (stats !== null) {
      row.maxLongTaskMs = Math.round(stats.maxLongMs);
      row.longTasks = stats.longCount;
      row.maxRafGapMs = Math.round(stats.maxGapMs);
      row.frames = stats.frames;
    } else {
      row.maxLongTaskMs = -1;
      row.maxRafGapMs = -1;
    }
    row.heapAfter = await heapMb(page);
    row.rssAfter = await treeRssMb();

    if (row.ready) row.playing = await play(page);
    log(`${shape.id} playing: ${row.playing}`);
  } catch (error) {
    row.outcome = row.outcome === "no outcome" ? `no outcome: ${String(error).split("\n")[0]}` : row.outcome;
  } finally {
    sampler?.stop();
    await liveness?.stop();
    row.rssPeak = Math.max(sampler?.peak() ?? 0, row.rssBefore, row.rssAfter);
    row.maxProbeMs = liveness?.max() ?? 0;
    row.crashed = crashed;
    row.pageErrors = pageErrors;
    row.survived = !crashed && (await answers(page)) && (await headingVisible(page));
    log(`${shape.id} done, survived ${String(row.survived)}, rss ${row.rssBefore} to ${row.rssPeak} MB`);
    await closeSoft(context);
    rmSync(staged, { force: true });
  }
  return row;
}

/** Presses Play, records fps and the longest rAF gap over 3 s, pauses. Returns the table cell. */
async function play(page: Page): Promise<string> {
  try {
    await page.getByRole("button", { name: "Play" }).click({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible({ timeout: 10_000 });
  } catch (error) {
    return `did not start: ${String(error).split("\n")[0]?.slice(0, 80) ?? ""}`;
  }
  const t0 = await now(page);
  const samples: number[] = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(250);
    samples.push(Number(await page.locator('[data-readout="fps"]').innerText({ timeout: 5000 }).catch(() => "NaN")));
  }
  const t1 = await now(page);
  const stats = await probeStats(page, t0, t1);
  await page.getByRole("button", { name: "Pause" }).click({ timeout: 10_000 }).catch(() => undefined);
  const finite = samples.filter(Number.isFinite);
  const mean = finite.length === 0 ? Number.NaN : finite.reduce((s, v) => s + v, 0) / finite.length;
  return `${mean.toFixed(1)} fps (min ${finite.length === 0 ? "n/a" : Math.min(...finite).toFixed(1)}), gap ${stats === null ? "n/a" : `${Math.round(stats.maxGapMs)} ms`}`;
}

// ---------------------------------------------------------------------------
// The tests

test.describe("hostile files through the real import worker", { tag: "@slow" }, () => {
  test.setTimeout(WEDGE_CAP_MS + 60_000);

  test.beforeAll(async ({ browser }, testInfo) => {
    if (!existsSync(`${rowsDir(testInfo)}/meta.json`)) {
      mkdirSync(rowsDir(testInfo), { recursive: true });
      writeFileSync(`${rowsDir(testInfo)}/meta.json`, JSON.stringify({ startUptime: await uptime() }));
    }
    await warm(browser);
  });

  test.afterAll(async ({ browser }, testInfo) => {
    const rows = EXPECTED.map(([id]) => loadRow<Row>(testInfo, id)).filter((r): r is Row => r !== undefined);
    const kills = ["kill-busy-loop", "alloc-fast"].map((n) => loadRow<KillRow>(testInfo, n)).filter((r): r is KillRow => r !== undefined);
    const meta = loadRow<{ startUptime: string }>(testInfo, "meta");
    const text = renderTable(rows, kills, { startUptime: meta?.startUptime ?? "n/a", endUptime: await uptime(), browser: `Chromium ${browser.version()}`, ceiling: ALLOC_CEILING_MB });
    const out = testInfo.outputPath("hostile-shapes.md");
    writeFileSync(out, text);
    await testInfo.attach("hostile-shapes.md", { path: out, contentType: "text/markdown" });
    // The tracked copy is refreshed only on request: a normal run leaves the tree clean.
    if (process.env.GT_UPDATE_RESULTS === "1") {
      const dir = fileURLToPath(new URL("./results/", import.meta.url));
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}hostile-shapes.md`, text);
    }
  });

  test("the chromium project launches with --enable-precise-memory-info (so the heap column is exact)", ({ browserName }, testInfo) => {
    expect(browserName).toBe("chromium");
    const args = (testInfo.project.use.launchOptions?.args ?? []) as string[];
    expect(args).toContain("--enable-precise-memory-info");
    expect(args).toContain("--autoplay-policy=no-user-gesture-required");
  });

  for (const [id, expectation] of EXPECTED) {
    const title = "refused" in expectation ? `refused with ${expectation.refused}` : expectation.playable === "slow" ? "accepted, plays or its prepare is killed at 10 s" : expectation.playable ? "accepted, plays" : "accepted, nothing to play";
    test(`${id}: ${title}`, async ({ browser }, testInfo) => {
      const shape = HOSTILE_SHAPES.find((s) => s.id === id);
      expect(shape, `${id} is defined in e2e/support/hostile.ts`).toBeDefined();
      if (shape === undefined) return;
      expect(shape.group, `${id} is in the group its expectation names`).toBe("refused" in expectation ? "refused" : "accepted");

      const row = await measureShape(browser, shape, "refused" in expectation ? expectation.refused : expectation.playable === "slow" ? "ok, player ready or prepare import-timeout" : expectation.playable ? "ok, player ready" : "ok, no playable track");
      saveRow(testInfo, id, row);

      expect(row.survived, `${id}: the page survives (no crash, answers, harness heading visible)`).toBe(true);
      expect(row.pageErrors, `${id}: no pageerror`).toEqual([]);
      if ("refused" in expectation) {
        expect(row.outcome, `${id}: refused with its typed code (not import-timeout, not a dead worker)`).toBe(expectation.refused);
        expect(row.wallMs, `${id}: refused within ${REFUSED_WALL_CAP_MS} ms`).toBeLessThan(REFUSED_WALL_CAP_MS);
        expect(row.maxLongTaskMs, `${id}: a refused file never holds the main thread for ${MAIN_THREAD_CAP_MS} ms`).toBeLessThan(MAIN_THREAD_CAP_MS);
      } else {
        expect(row.outcome, `${id}: accepted`).toBe("ok");
        if (expectation.playable === "slow") {
          // Accepted by the importer, but preparing the track can pass the host's 10 s kill: then it is a typed failure and the page lives.
          expect(row.after, `${id}: the player is ready, or its prepare was killed as import-timeout`).toMatch(/^(player ready|prepare failed \(import-timeout\))/);
        } else if (expectation.playable) expect(row.after, `${id}: the player is ready`).toMatch(/^player ready/);
        else expect(row.after, `${id}: nothing to play`).toBe("no playable track");
      }
    });
  }

  test("kill: a real worker that never returns is killed at 10 s as import-timeout, the page stays alive, the real worker works again", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    const context = await browser.newContext();
    await context.addInitScript(installProbe);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    let crashed = false;
    let workersSeen = 0;
    page.on("crash", () => (crashed = true));
    page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 200)));
    page.on("worker", () => workersSeen++);
    const small = { name: "small.gp3", mimeType: "application/octet-stream", buffer: Buffer.from(gp3(2, 1, 1)) };
    const fields: [string, string][] = [];
    let liveness: ReturnType<typeof startLiveness> | undefined;
    try {
      await open(page);
      liveness = startLiveness(page, () => crashed);
      // The dev hook builds the worker: a real Worker (a blob module) that spins forever.
      await page.evaluate(() => {
        const hook = (window as unknown as ProbeWindow).__gtHarness;
        if (hook === undefined) throw new Error("no dev hook");
        const url = URL.createObjectURL(new Blob(["while (true) {}"], { type: "text/javascript" }));
        hook.workerFactory = () => new Worker(url);
      });
      const t0 = await now(page);
      const wall0 = Date.now();
      await page.locator('input[type="file"]').setInputFiles(small);
      await page.waitForTimeout(2000);
      const spinning = await blobWorkerTargets(browser);
      await page.getByTestId("import-failure").waitFor({ timeout: 25_000 });
      const failedAt = Date.now();
      const waited = failedAt - wall0;
      const text = await page.getByTestId("import-failure").innerText();
      await page.waitForTimeout(1500);
      const t1 = await now(page);
      const stats = await probeStats(page, t0, t1);
      // terminate() of a spinning worker takes a moment to take effect: poll until its DevTools target is gone.
      let goneAfterMs = -1;
      while (Date.now() - failedAt < 10_000) {
        if ((await blobWorkerTargets(browser)) === 0) {
          goneAfterMs = Date.now() - failedAt;
          break;
        }
        await page.waitForTimeout(250);
      }
      fields.push(["outcome", FAILURE_CODES.exec(text)?.[0] ?? text.trim()]);
      fields.push(["failure shown after", `${waited} ms`]);
      fields.push(["the spinning worker's DevTools target: present 2 s in, gone after the failure shown", `${spinning} worker, ${goneAfterMs < 0 ? "never (10 s)" : `${goneAfterMs} ms`}`]);
      fields.push(["main thread over the window", stats === null ? "n/a" : `longest long task ${Math.round(stats.maxLongMs)} ms, longest rAF gap ${Math.round(stats.maxGapMs)} ms, ${stats.frames} frames`]);
      fields.push(["longest CDP round trip", `${liveness.max()} ms`]);

      expect(text, "the kill is an import-timeout").toContain("import-timeout");
      expect(waited, "killed at about 10 s, not before").toBeGreaterThanOrEqual(KILL_MS - 500);
      expect(waited, "killed at about 10 s, not much after").toBeLessThan(KILL_MS + 3000);
      expect(workersSeen, "a real worker was created").toBeGreaterThanOrEqual(1);
      expect(spinning, "the busy worker was running before the kill").toBe(1);
      expect(goneAfterMs, "the busy worker is gone within 10 s of the kill (terminated, not abandoned)").toBeGreaterThanOrEqual(0);
      expect(stats, "the probe answered").not.toBeNull();
      expect(stats?.maxGapMs ?? Number.POSITIVE_INFINITY, "the page kept painting: no rAF gap of 500 ms while the worker spun").toBeLessThan(500);
      expect(stats?.maxLongMs ?? Number.POSITIVE_INFINITY, "no long task of 500 ms on the main thread").toBeLessThan(500);
      expect(await answers(page), "the page answers").toBe(true);
      expect(pageErrors).toEqual([]);

      // Afterwards the real worker works again.
      await page.evaluate(() => {
        const hook = (window as unknown as ProbeWindow).__gtHarness;
        if (hook !== undefined) delete hook.workerFactory;
      });
      await page.locator('input[type="file"]').setInputFiles(small);
      await expect(page.getByTestId("import-report")).toBeVisible({ timeout: 20_000 });
      fields.push(["afterwards", "the real worker imported a file"]);
    } finally {
      await liveness?.stop();
      saveRow(testInfo, "kill-busy-loop", { id: "kill-busy-loop", description: "a real worker running `while (true) {}` through the dev hook's worker factory", fields });
      await closeSoft(context);
    }
  });

  // Last, in its own test: a renderer crash must not hide any other result.
  test("memory: a real worker that allocates 64 MB arrays as fast as it can (measurement only, nothing is asserted about the outcome)", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    const context = await browser.newContext();
    await context.addInitScript(installProbe);
    const page = await context.newPage();
    const pageErrors: string[] = [];
    let crashed = false;
    const fields: [string, string][] = [];
    let watchdog = false;
    let watchdogMb = 0;
    const limitMb = ALLOC_CEILING_MB + ALLOC_WATCHDOG_MARGIN_MB;
    page.on("crash", () => (crashed = true));
    page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 200)));
    const sampler = startRssSampler((mb) => {
      if (mb > limitMb && !watchdog) {
        watchdog = true;
        watchdogMb = mb;
        void context.close().catch(() => undefined);
      }
    });
    let liveness: ReturnType<typeof startLiveness> | undefined;
    try {
      await open(page);
      const rssBefore = await treeRssMb();
      liveness = startLiveness(page, () => crashed || watchdog);
      const blocks = Math.max(1, Math.floor(ALLOC_CEILING_MB / 64));
      await page.evaluate((n) => {
        const hook = (window as unknown as ProbeWindow).__gtHarness;
        if (hook === undefined) throw new Error("no dev hook");
        // Retained 64 MB arrays filled with xorshift noise (so the OS cannot compress them away), as fast as the worker can; at the ceiling it spins until killed.
        const source = `const keep = []; let s = 123456789; onmessage = () => { for (;;) { if (keep.length < ${n}) { const a = new Float64Array(8 * 1024 * 1024); for (let i = 0; i < a.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; a[i] = s; } keep.push(a); } } };`;
        const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        hook.workerFactory = () => new Worker(url);
      }, blocks);
      const wall0 = Date.now();
      let outcome = "no outcome";
      try {
        await page.locator('input[type="file"]').setInputFiles({ name: "small.gp3", mimeType: "application/octet-stream", buffer: Buffer.from(gp3(2, 1, 1)) });
        await page.getByTestId("import-failure").waitFor({ timeout: 25_000 });
        outcome = FAILURE_CODES.exec(await page.getByTestId("import-failure").innerText())?.[0] ?? "failure";
      } catch (error) {
        outcome = crashed ? "no outcome: the page crashed" : `no outcome: ${String(error).split("\n")[0]?.slice(0, 100) ?? ""}`;
      }
      const waited = Date.now() - wall0;
      await new Promise((r) => setTimeout(r, 2000));
      const rssAfter = await treeRssMb();
      fields.push(["worker allocation", `64 MB arrays, retained, up to ${ALLOC_CEILING_MB} MB (${blocks} arrays), then spinning`]);
      fields.push(["renderer crashed", crashed ? "YES" : "no"]);
      fields.push(["outcome shown", outcome]);
      fields.push(["after", `${waited} ms`]);
      fields.push(["watchdog closed the page", watchdog ? `yes, at ${watchdogMb} MB` : "no"]);
      fields.push(["browser RSS MB before, peak, 2 s after", `${rssBefore}, ${Math.max(sampler.peak(), rssBefore)}, ${rssAfter}`]);
      fields.push(["page answers afterwards", crashed || watchdog ? "n/a" : String(await answers(page))]);
      fields.push(["pageerrors", String(pageErrors.length)]);
      expect(fields.length, "a result was recorded").toBeGreaterThan(0);
    } finally {
      sampler.stop();
      await liveness?.stop();
      saveRow(testInfo, "alloc-fast", { id: "alloc-fast", description: "a real worker that allocates 64 MB arrays in a loop and keeps them", fields });
      await closeSoft(context);
    }
  });
});
