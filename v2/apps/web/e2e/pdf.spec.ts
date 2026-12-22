import { expect, test, type Page } from "@playwright/test";
import { makeBombPdf, makePdf, type DrawBar, type DrawBeat } from "../../../packages/pdftab/test/makePdf";
import { openApp, withSession } from "./support/app";

/**
 * A PDF added through the Library and played: the reader runs in the browser (pdf.js loaded only now, its worker from
 * the page's own origin), the import panel shows what it was unsure of, Play lights the neck and moves along the tab.
 * The PDF is drawn here by the package's own test generator; no real PDF is involved.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const beat = (tick: number, string: number, fret: number): DrawBeat => ({
  tick,
  duration: 960,
  rest: false,
  base: 4,
  dots: 0,
  tuplet: false,
  notes: [{ string, fret, dead: false, vibrato: false, palmMute: false, letRing: false }],
});
const bar = (...frets: [number, number][]): DrawBar => ({ length: 3840, beats: frets.map(([string, fret], i) => beat(i * 960, string, fret)) });

const BARS: DrawBar[] = [
  bar([6, 0], [5, 2], [4, 2], [3, 1]),
  bar([3, 0], [4, 2], [5, 2], [6, 0]),
  bar([2, 3], [3, 2], [4, 0], [5, 3]),
  bar([6, 3], [5, 2], [4, 0], [3, 0]),
];

async function pdfFile(name = "Warm up.pdf"): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await makePdf(BARS, { title: "Warm up", artist: "Nobody", tuning: "E A D G B E", tempo: 120 })) };
}

const BLANK = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";

const panel = (page: Page) => page.getByRole("region", { name: "Adding a file" });

/** Everything the page logs at error level, and uncaught errors. */
function watchConsole(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(m.text());
  });
  page.on("pageerror", (e) => seen.push(String(e)));
  return seen;
}

test("a PDF is read, confirmed with what the reader was sure of, and plays", async ({ page }) => {
  const errors = watchConsole(page);
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([await pdfFile()]);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByText("PDF", { exact: true })).toBeVisible();
  await expect(panel(page).getByText(/Check it against the page/)).toBeVisible();
  // A reading of a drawing is never called reliable.
  await expect(panel(page).getByText("Mostly right").first()).toBeVisible();
  expect(await withSession(page, (s) => s.library.getState().total)).toBe(0);
  await panel(page).getByRole("button", { name: "Add and play" }).click();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  await withSession(page, (s) => s.shell.commands.dismissToast());

  const head = page.locator(".play-head");
  const first = await head.innerText();
  await withSession(page, (s) => s.play.commands.play());
  await expect.poll(async () => page.locator('svg[data-neck] [data-marker][data-kind="active"]').count(), { timeout: 5000 }).toBeGreaterThan(0);
  await expect.poll(async () => head.innerText(), { timeout: 8000 }).not.toBe(first);

  // 60 frames a second while it plays.
  const result = await page.evaluate(
    () =>
      new Promise<{ fps: number; longest: number }>((resolve) => {
        const times: number[] = [];
        const step = (at: number): void => {
          times.push(at);
          if (at - (times[0] ?? at) < 2500) requestAnimationFrame(step);
          else {
            const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
            resolve({ fps: (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0), longest: Math.max(...gaps) });
          }
        };
        requestAnimationFrame(step);
      }),
  );
  expect(result.fps).toBeGreaterThan(58);
  expect(result.longest).toBeLessThan(50);
  await withSession(page, (s) => s.play.commands.pause());
  expect(errors).toEqual([]);
});

test("pdf.js is not loaded until a PDF is opened, and a file that is not a PDF never loads it", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (r) => {
    // pdf.js, its worker and the reader (not the worktree's own folder name, which can hold "pdf" too).
    if (/pdfjs-dist|pdf\.worker|pdfWorker|\/pdftab\/src\//.test(new URL(r.url()).pathname)) loaded.push(new URL(r.url()).pathname);
  });
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([{ name: "a.atex", mimeType: "text/plain", buffer: Buffer.from('\\title "A"\n\\tempo 100\n\\track "G"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n3.3.4 5.3.4 3.3.4 5.3.4 |') }]);
  await expect(page.getByRole("heading", { name: "a.atex" })).toHaveCount(0);
  await expect.poll(async () => withSession(page, (s) => s.library.getState().total)).toBe(1);
  expect(loaded).toEqual([]);
  // One file on its own opens in Play: back to the Library for the next.
  await page.goto("/#/library");
  await page.locator('input[type="file"]').setInputFiles([await pdfFile()]);
  await expect(panel(page)).toBeVisible();
  await expect.poll(() => loaded.length).toBeGreaterThan(0);
});

test("a PDF with nothing in it is refused in plain words and nothing is added", async ({ page }) => {
  const errors = watchConsole(page);
  await openApp(page);
  // One empty page: no tab, no pictures, no text.
  await page.locator('input[type="file"]').setInputFiles([{ name: "blank.pdf", mimeType: "application/pdf", buffer: Buffer.from(BLANK) }]);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByText("This PDF is a scan. GuitarTutor cannot read scanned tabs.")).toBeVisible();
  expect(await withSession(page, (s) => s.library.getState().total)).toBe(0);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test("a PDF made to be heavy is refused within the time limit while the page keeps answering", async ({ page }) => {
  test.setTimeout(75_000);
  await openApp(page);
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number[] };
    w.gaps = [];
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.gaps.push(now - last);
      last = now;
    }, 20);
  });
  const started = Date.now();
  await page.locator('input[type="file"]').setInputFiles([{ name: "heavy.pdf", mimeType: "application/pdf", buffer: Buffer.from(await makeBombPdf()) }]);
  await expect(panel(page).getByText(/too complicated|took too long/)).toBeVisible({ timeout: 40_000 });
  expect(Date.now() - started).toBeLessThan(40_000);
  // The page answered all along: no gap between two ticks of a 20 ms timer was longer than a third of a second.
  const longest = await page.evaluate(() => Math.max(...(window as unknown as { gaps: number[] }).gaps));
  expect(longest).toBeLessThan(350);
  expect(await withSession(page, (s) => s.library.getState().total)).toBe(0);
});

test("canceling while a PDF reads stops its worker, and a second PDF afterwards reads fine", async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    const w = window as unknown as { workers: { made: number; ended: number } };
    w.workers = { made: 0, ended: 0 };
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        w.workers.made++;
      }
      override terminate(): void {
        w.workers.ended++;
        super.terminate();
      }
    };
  });
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([{ name: "heavy.pdf", mimeType: "application/pdf", buffer: Buffer.from(await makeBombPdf()) }]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { workers: { made: number } }).workers.made)).toBeGreaterThan(0);
  const before = await page.evaluate(() => (window as unknown as { workers: { ended: number } }).workers.ended);
  await withSession(page, (s) => s.library.commands.cancelImport());
  // The worker that was reading is terminated at once, not left to run to its end.
  await expect.poll(() => page.evaluate(() => (window as unknown as { workers: { ended: number } }).workers.ended)).toBeGreaterThan(before);
  await expect(panel(page)).toHaveCount(0);
  await page.locator('input[type="file"]').setInputFiles([await pdfFile("real.pdf")]);
  await expect(panel(page).getByText(/Check it against the page/)).toBeVisible({ timeout: 15_000 });
});
