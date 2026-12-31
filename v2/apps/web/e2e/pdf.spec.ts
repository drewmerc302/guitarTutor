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

/** A chord sheet of made-up words, typed in Courier. */
const SHEET = ["[Intro]", "G   D/F#", "", "[Verse 1]", "G           Em", "Paper boats are sailing", "     C        D", "down a gutter", "", "[Chorus]", "C        G", "Row them home", "D", "over the puddle"];

function sheetFile(): { name: string; mimeType: string; buffer: Buffer } {
  const text = `BT /F1 10 Tf 14 TL 40 780 Td ${SHEET.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${String(text.length)}>>stream\n${text}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Courier>>",
  ];
  return { name: "Nobody - Paper Boats - chords.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n${objects.map((o, i) => `${String(i + 1)} 0 obj${o}endobj\n`).join("")}trailer<</Root 1 0 R>>\n%%EOF`) };
}

test("a chord sheet opens in Practice with its words, plays from a part or a chord that is pressed, and is there after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([sheetFile()]);
  await expect(page).toHaveURL(/#\/practice\/songs$/);
  const song = page.locator('[data-part="song"]');
  // The chords stand between the words in the page: the words alone make the line.
  const line = song.getByRole("region", { name: "Words and chords" }).locator("p").nth(1);
  expect((await line.locator("bdi").allTextContents()).join("")).toBe("Paper boats are sailing");
  await expect(page.locator('[data-part="drill-name"]')).toHaveText("Paper Boats");
  await expect(page).toHaveTitle("Paper Boats | Songs | Guitar Tutor");
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await expect(page).toHaveScreenshot("song-sheet.png");
  await withSession(page, (s) => s.practice.commands.setTempo(240));
  const now = song.locator('.practice-song-chord[aria-current="step"]');
  const card = song.locator('[data-at="now"] [data-part="name"]');
  // A part of the map is a place to go to: it waits there, and Play goes on from it.
  await page.getByRole("button", { name: /Chorus/ }).click();
  await expect(card).toHaveText("C");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // It moves on by itself, a bar for each chord.
  await expect(now).toHaveText("G", { timeout: 5000 });
  await song.getByRole("button", { name: "Play from Em" }).click();
  await expect(card).toHaveText("Em");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  // Paused it keeps its place, and the same song as tab begins there, at the same tempo; and back.
  const bar = await page.locator(".play-fact-bar").innerText();
  expect(bar).not.toContain("Bar 1 of");
  const other = (name: string): Promise<void> => page.locator('[data-part="words-or-tab"]').getByRole("radio", { name, exact: true }).check({ force: true });
  await other("Tab");
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator(".play-fact-bar")).toHaveText(bar);
  await expect(page.getByRole("button", { name: "Speed 240 bpm" })).toBeVisible();
  await other("Words");
  await expect(song).toBeVisible();
  await expect(page.locator(".play-fact-bar")).toHaveText(bar);
  await expect(page.getByRole("button", { name: "Speed 240 bpm" })).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-part="drill-name"]')).toHaveText("Paper Boats");
  await expect(song).toBeVisible();
  // A song has a page of its own: Progressions is as the player left it, and the song is with the others in Songs.
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await page.getByRole("link", { name: "Progressions", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "More progressions" })).toBeVisible();
  await expect(song).toHaveCount(0);
  await page.getByRole("link", { name: "Songs", exact: true }).click();
  await page.getByRole("button", { name: /^Practice Paper Boats/ }).click();
  await expect(song).toBeVisible();
  await page.getByRole("link", { name: "Songs", exact: true }).click();
  await expect(song).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Songs" })).toBeFocused();
  await page.getByRole("button", { name: /^Practice Paper Boats/ }).click();
  await expect(song).toBeVisible();
});

test("the strums of a chord sheet are the button for the other patterns, which open right under them", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([sheetFile()]);
  const box = page.locator('[data-part="song"] [data-part="strum-field"]');
  const field = page.getByRole("button", { name: /^Strum: / });
  const list = page.getByRole("group", { name: "Strumming patterns" });
  // One place to pick it from: the row of controls has none of its own.
  await expect(field).toHaveCount(1);
  const before = await box.boundingBox();
  const middle = { x: (before?.width ?? 0) / 2, y: (before?.height ?? 0) * 0.6 };
  await box.click({ position: middle });
  await expect(list.getByRole("radio", { checked: true })).toBeFocused();
  const open = await list.boundingBox();
  expect(open?.y).toBeGreaterThanOrEqual((before?.y ?? 0) + (before?.height ?? 0));
  expect((open?.y ?? 0) + (open?.height ?? 0)).toBeLessThanOrEqual(820);
  await box.click({ position: middle });
  await expect(list).toBeHidden();
  // The longest pattern is all in sight, in a box of the same height.
  await box.click({ position: middle });
  await list.locator(".practice-pattern", { hasText: "Sixteenth push" }).click();
  await expect(list).toBeHidden();
  await expect(field).toHaveAccessibleName("Strum: Sixteenth push");
  await expect(box.locator('[data-part="slot"]')).toHaveCount(16);
  expect(await box.boundingBox()).toEqual(before);
  expect(await box.locator(".practice-grid").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("the chords of a song are tapped along with the space bar once, and then last as long as they were tapped", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openApp(page);
  await page.locator('input[type="file"]').setInputFiles([sheetFile()]);
  await page.getByRole("button", { name: "Tap the timing" }).click();
  const what = page.locator('[data-part="tap-what"]');
  await expect(what).toHaveText("Play the recording. Tap when G begins.");
  // Nine chords, and one tap more for the end of the last. The button that has the focus is not pressed by them, nor does the drill start.
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(250);
  }
  await expect(what).toHaveText("Tap when the last chord ends.");
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Space");
  await expect(page.locator('[data-part="tap-bar"]')).toHaveCount(0);
  await expect(page.locator('[data-part="song-timing"]')).toContainText(/Tapped at \d+ bpm/);
  await expect(page.locator('[data-at="now"] [data-part="left"]')).toContainText(/beat/);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
});
