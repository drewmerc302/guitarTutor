import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The session in a real browser: worker, IndexedDB, audio clock, addresses and
 * keys. It asks the session itself, not the screens, so it holds whatever the
 * screens look like.
 */
test.use({ viewport: { width: 1180, height: 820 } });

const BLUES = "blues-12bar-bm";

const rows = (page: Page) => withSession(page, (s) => s.ready.then(() => s.library.getState().rows.map((r) => ({ id: r.id, title: r.title }))));
const place = (page: Page) => withSession(page, (s) => s.play.frame.get()?.tick ?? -1);

function problemsOf(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

test("an imported song is in the library after a reload, opens and plays", async ({ page }) => {
  const problems = problemsOf(page);
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await page.reload();
  const saved = await rows(page);
  expect(saved.map((r) => r.id)).toEqual([id]);
  await expect(page.getByText(saved[0]?.title ?? "no title").first()).toBeVisible();

  expect(await withSession(page, (s, item) => s.library.commands.openItem(item), id)).toEqual({ ok: true });
  await expect(page).toHaveURL(/#\/play$/);
  await withSession(page, (s) => s.play.commands.play());
  await expect.poll(() => place(page)).toBeGreaterThan(960);
  await withSession(page, (s) => s.play.commands.pause());
  expect(problems).toEqual([]);
});

test("an exported song is the file that was imported, byte for byte", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await page.reload();
  const [download] = await Promise.all([page.waitForEvent("download"), withSession(page, (s, item) => s.ready.then(() => s.library.commands.exportItem(item)), id)]);
  expect(download.suggestedFilename()).toBe(`${BLUES}.atex`);
  expect(readFileSync(await download.path(), "utf8")).toBe(readFileSync(new URL(`../../../fixtures/${BLUES}/source.atex`, import.meta.url), "utf8"));
});

test("with storage blocked the app says so and still works", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
  });
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  expect(await withSession(page, (s) => s.shell.getState().storageNotice)).toMatch(/not letting Guitar Tutor save/);
  expect(await withSession(page, (s, item) => s.library.commands.openItem(item), id)).toEqual({ ok: true });
  expect(await withSession(page, (s) => s.play.getState().status)).toBe("ready");
});

test("a change made just before the page goes away is saved", async ({ page }) => {
  await openApp(page);
  await withSession(page, (s) => s.shell.commands.setLatency(-45));
  await page.reload();
  expect(await withSession(page, (s) => s.ready.then(() => s.shell.getState().settings.latencyMs))).toBe(-45);
});

test("an Explore link shows the same lens in another browser", async ({ page, browser }) => {
  await openApp(page, { hash: "#/explore" });
  const made = await withSession(page, async (s) => {
    s.explore.commands.setKey({ letter: "D", accidental: 0 }, "ionian");
    s.shell.commands.setCapo(2);
    s.explore.commands.setLens({ type: "scale", scale: "mixolydian" });
    s.explore.commands.setPositionSystem("3nps");
    s.explore.commands.stepPosition(1);
    const { title, choice, position } = s.explore.getState();
    return { link: (await s.explore.commands.copyLink()).link ?? "", title, choice, index: position.index };
  });
  expect(made.link).toMatch(/#\/explore\/v1\./);

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(made.link);
  await expect
    .poll(() =>
      withSession(other, (s) => {
        const { title, choice, position } = s.explore.getState();
        return { title, choice, index: position.index };
      }),
    )
    .toEqual({ title: made.title, choice: made.choice, index: made.index });
  expect(await withSession(other, (s) => ({ screen: s.shell.getState().screen, capo: s.shell.getState().instrument.capo }))).toEqual({ screen: "explore", capo: 2 });
  await context.close();
});

test("a damaged link changes nothing and says so", async ({ page }) => {
  await openApp(page, { hash: "#/explore/v1.nonsense%E0" });
  await expect.poll(() => withSession(page, (s) => s.explore.getState().message)).toMatch(/link is damaged/);
});

for (const [screen, name] of [["play", "Play"], ["explore", "Explore"], ["practice", "Practice"], ["library", "Library"]] as const) {
  test(`#/${screen} opens ${name}`, async ({ page }) => {
    const problems = problemsOf(page);
    await openApp(page, { hash: `#/${screen}` });
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("main")).toBeVisible();
    expect(await withSession(page, (s) => s.shell.getState().screen)).toBe(screen);
    expect(problems).toEqual([]);
  });
}

test("keys work the player only on Play, and a text field keeps its own", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await withSession(page, (s, item) => s.library.commands.openItem(item), id);
  const playing = () => withSession(page, (s) => s.play.getState().transport?.playing);
  await page.keyboard.press("Space");
  expect(await playing()).toBe(true);
  await page.keyboard.press("PageDown");
  expect(await playing()).toBe(false);

  await page.evaluate(() => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press("Space");
  expect(await playing()).toBe(false);
  await page.evaluate(() => (document.activeElement as HTMLElement).remove());

  await page.goto("/#/explore");
  await page.keyboard.press("Space");
  expect(await playing()).toBe(false);
});

test("leaving for the harness stops the player and its keys", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await withSession(page, (s, item) => s.library.commands.openItem(item), id);
  await withSession(page, (s) => s.play.commands.play());
  await page.evaluate(() => {
    window.location.hash = "#/harness";
  });
  await expect(page.getByRole("heading", { level: 2, name: "Import harness" })).toBeVisible();
  const playing = () => withSession(page, (s) => s.play.getState().transport?.playing);
  expect(await playing()).toBe(false);
  await page.keyboard.press("Space");
  expect(await playing()).toBe(false);
});
