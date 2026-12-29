import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Scenario } from "../test/library/support/mount";
import { openApp, withSession } from "./support/app";
import { leastTarget, settled } from "./support/layout";

/**
 * The Library in a real browser: the list, adding files, the progression
 * builder, text that is hostile, a library of 2,000 items, and the narrow
 * sizes. States that are hard to reach with the real session are drawn on a
 * fake one (test/library/support/mount.tsx). The baselines are macOS headless
 * Chromium, like those of the other specs.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

const fixture = (name: string): Buffer => readFileSync(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));
const file = (name: string, content: string | Buffer): { name: string; mimeType: string; buffer: Buffer } => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(content),
});

/** Three bends on the open string: the importer warns about each. */
const OPEN_BENDS = [
  '\\title "Bends and trouble"',
  "\\tempo 100",
  '\\track "Guitar"',
  "\\staff {tabs}",
  "\\tuning (E4 B3 G3 D3 A2 E2)",
  "0.3{be bend (0 0 30 4 60 4)}.2 0.2.2 | 0.3{be bend (0 0 30 4 60 4)}.2 3.2.2 | 0.1{be bend (0 0 30 4 60 4)}.1 |",
].join("\n");

/** Two tracks: a six-string lead and a four-string bass. A bend in the lead gives the importer something to warn about, so the file stops at the confirm panel. */
const TWO_TRACKS = [
  '\\title "Two parts"',
  "\\tempo 100",
  '\\track "Lead"',
  "\\staff {tabs}",
  "\\tuning (E4 B3 G3 D3 A2 E2)",
  "0.3{be bend (0 0 30 4 60 4)}.2 5.3.4 3.3.4 5.3.4 |",
  '\\track "Bass"',
  "\\staff {tabs}",
  "\\tuning (G2 D2 A1 E1)",
  "3.3.4 5.3.4 3.3.4 5.3.4 |",
].join("\n");

/** The same two parts with nothing to warn about: added at once. */
const CLEAN_TWO = TWO_TRACKS.replace("0.3{be bend (0 0 30 4 60 4)}.2", "3.3.4");

const lib = (page: Page): Locator => page.locator(".lib");
const items = (page: Page): Locator => page.getByRole("list", { name: /^(Your songs|Saved practice)$/ }).getByRole("listitem");
/** The verb button of a row: Play, Practice or Open, then the title. */
const open = (page: Page, title: string): Locator => page.getByRole("button", { name: new RegExp(`^(Play|Practice|Open) ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
const panel = (page: Page): Locator => page.getByRole("region", { name: "Adding a file" });
const total = (page: Page): Promise<number> => withSession(page, (s) => s.library.getState().total);
/** What the page says about the list: results, deleting, exporting, saving. */
const listStatus = (page: Page): Locator => page.locator("[data-list-status]");
/** What the page says about the file being added. */
const importStatus = (page: Page): Locator => page.locator("[data-import-status]");

/**
 * Records, from now on, every text a status region takes (empty ones too) and every
 * alert that appears anywhere: what a screen reader would be told, in order.
 */
async function record(page: Page, selector: string): Promise<() => Promise<string[]>> {
  await page.evaluate((sel) => {
    const log: string[] = [];
    (window as unknown as { __told: string[] }).__told = log;
    const region = document.querySelector(sel);
    if (region === null) throw new Error(`no ${sel}`);
    new MutationObserver(() => log.push((region.textContent ?? "").trim())).observe(region, { childList: true, characterData: true, subtree: true });
    new MutationObserver((muts) => {
      for (const m of muts)
        for (const n of m.addedNodes) if (n instanceof Element && (n.matches("[role=alert]") || n.querySelector("[role=alert]") !== null)) log.push(`alert: ${(n.textContent ?? "").trim()}`);
    }).observe(document.body, { childList: true, subtree: true });
  }, selector);
  return () => page.evaluate(() => (window as unknown as { __told: string[] }).__told);
}

/** Text that is cut off: by an ellipsis, or by a box that hides what does not fit. */
async function clipped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".lib *")) {
      if (el.closest(".op-hidden") !== null || (el.textContent ?? "").trim() === "") continue;
      const style = getComputedStyle(el);
      const hides = style.textOverflow === "ellipsis" || style.overflowX === "hidden" || style.overflowX === "clip";
      if (hides && el.scrollWidth > el.clientWidth + 1) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").slice(0, 24)}" ${el.scrollWidth} > ${el.clientWidth}`);
    }
    return out.slice(0, 5);
  });
}

/** Hands files to the page as the file dialog would. */
async function choose(page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles(files);
}

/** Drops files on the page, as a drag from the desktop would. */
async function dropOnPage(page: Page, files: { name: string; text: string }[]): Promise<void> {
  await page.evaluate((list) => {
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File([f.text], f.name));
    const send = (type: string): void => void document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    send("dragenter");
    send("dragover");
    send("drop");
  }, files);
}

/** Elements of the screen that reach past the window's edges, or that are cut off by a box with a hidden overflow. */
async function offenders(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const width = document.documentElement.clientWidth;
    for (const el of document.querySelectorAll<HTMLElement>(".lib *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (el.closest(".op-hidden") !== null) continue;
      if (r.right > width + 1 || r.left < -1) out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").slice(0, 30)}" at ${Math.round(r.left)} to ${Math.round(r.right)}`);
    }
    return out.slice(0, 5);
  });
}

/** Controls that are smaller than the density asks: 44 px each way on touch, 32 px tall and 28 wide with a mouse (6.1 rule 6, DX-02). */
async function smallTargets(page: Page): Promise<string[]> {
  const least = await leastTarget(page);
  return page.evaluate(({ across, down }) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".lib button, .lib select, .lib input[type=text], .lib input[type=search], .lib summary")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < down || r.width < across) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out.slice(0, 5);
  }, least);
}

/** Draws a hard-to-reach state on a fake session. The dev server may reload the page once while it finds dependencies, so retry then. */
async function scenario(page: Page, name: Scenario, width = 1180): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      if (page.url() === "about:blank") await page.goto("/#/harness");
      await page.evaluate<void>(`import("/test/library/support/mount.tsx").then((m) => m.showScenario(${JSON.stringify(name)}, ${String(width)}))`);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

test.describe("an empty library", () => {
  test("says what to do in one line, with the drop zone", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("heading", { level: 1, name: "Songs" })).toBeVisible();
    await expect(page.getByText("No songs yet.")).toBeVisible();
    await expect(page.getByText("Drop a Guitar Pro, MusicXML, alphaTex or PDF file here, or choose one.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a file" })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(lib(page)).toHaveScreenshot("empty.png", SNAPSHOT);
  });

  test("takes a file from the file dialog", async ({ page }) => {
    await openApp(page);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Add a file" }).click()]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles(file("blues.atex", fixture("blues-12bar-bm")));
    await expect(panel(page)).toBeVisible();
  });
});

test.describe("the list", () => {
  test("shows the songs, and what was saved while practicing on a page of its own; the verb opens it", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2", "seven-string"] });
    await withSession(page, (s) => {
      s.library.commands.setProgressionKey({ letter: "A", accidental: 0 }, "aeolian");
      for (const name of ["Am", "F", "C", "G"]) s.library.commands.addChord(name);
      void s.library.commands.saveProgression("Am F C G");
      s.explore.commands.saveLens("Morning box");
    });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await expect(items(page)).toHaveCount(3);
    await expect(lib(page)).toHaveScreenshot("list.png", SNAPSHOT);
    await page.goto("/#/saved");
    await expect(open(page, "Morning box")).toBeVisible();
    await expect(items(page)).toHaveCount(2);
    await page.goto("/#/library");
    await open(page, "Minor blues in B").click();
    await expect(page).toHaveURL(/#\/play$/);
  });

  test("finds by title, and by kind", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
    await withSession(page, (s) => void s.explore.commands.saveLens("Morning box"));
    await expect(items(page)).toHaveCount(2);
    await page.getByRole("searchbox", { name: "Search" }).fill("drop");
    await expect(items(page)).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search" }).fill("zzzz");
    await expect(page.getByText("Nothing matches \u201czzzz\u201d.")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(items(page)).toHaveCount(2);
    await page.goto("/#/saved");
    await page.getByRole("tab", { name: "Saved views" }).click();
    await expect(items(page)).toHaveCount(1);
    await page.getByRole("tab", { name: "Progressions" }).click();
    await expect(page.getByText("No progressions yet.")).toBeVisible();
  });

  test("after Clear the search the focus is in the search field, and after a closest name it is on the first result", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
    const search = page.getByRole("searchbox", { name: "Search" });
    await search.fill("zzzz");
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(search).toBeFocused();
    await search.fill("mnor blus");
    await expect(page.getByText("Closest names")).toBeVisible();
    await page.getByRole("button", { name: "Minor blues in B" }).click();
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first().getByRole("button").first()).toBeFocused();
  });

  test("renames, exports and deletes one step from the row; delete can be undone", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    const more = page.getByRole("button", { name: "More for Minor blues in B", exact: true });
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Rename Minor blues in B", exact: true }).click();
    await expect(page.getByRole("form", { name: "Rename Minor blues in B" })).toBeVisible();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("Slow blues");
    await name.press("Enter");
    await expect(open(page, "Slow blues")).toBeVisible();

    await page.getByRole("button", { name: "More for Slow blues", exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Slow blues", exact: true }).click()]);
    expect(download.suggestedFilename()).toBe("blues-12bar-bm.atex");
    await expect(listStatus(page)).toContainText("Exported");

    await page.getByRole("button", { name: "Delete Slow blues", exact: true }).click();
    await expect(items(page)).toHaveCount(0);
    expect(await total(page)).toBe(0);
    await expect(listStatus(page)).toHaveText("Deleted \u201cSlow blues\u201d.");
    // Nothing in the shell says it, so the screen does.
    await expect(page.locator(".op-toast")).not.toContainText("Slow blues");
    const undo = page.getByRole("button", { name: "Undo deleting Slow blues", exact: true });
    await expect(undo).toBeFocused();
    await undo.click();
    await expect(open(page, "Slow blues")).toBeVisible();
    await expect(open(page, "Slow blues")).toBeFocused();
    expect(await total(page)).toBe(1);
    await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  });

  test("a delete is made at once, and each deleted item keeps its own Undo, with no timer", async ({ page }) => {
    await page.clock.install();
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
    for (const title of ["Minor blues in B", "Drop D capo 2"]) {
      await page.getByRole("button", { name: `More for ${title}`, exact: true }).click();
      await page.getByRole("button", { name: `Delete ${title}`, exact: true }).click();
      await expect(page.getByRole("button", { name: `Undo deleting ${title}`, exact: true })).toBeFocused();
    }
    expect(await total(page)).toBe(0);
    // Last deleted first.
    const undo = page.getByRole("list", { name: "Deleted items" }).getByRole("button");
    await expect(undo).toHaveText(["Undo", "Undo"]);
    await expect(undo.first()).toHaveAccessibleName("Undo deleting Drop D capo 2");
    // Nothing runs out: a minute on, and a trip to another screen and back, change nothing.
    await page.clock.runFor(60_000);
    await page.getByRole("link", { name: "Practice" }).click();
    await page.getByRole("link", { name: "Songs" }).click();
    await expect(undo).toHaveCount(2);
    await undo.first().click();
    await expect(open(page, "Drop D capo 2")).toBeFocused();
    await expect(undo).toHaveCount(1);
  });

  test("a rename that is refused says why, in the box", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.getByRole("button", { name: "More for Minor blues in B", exact: true }).click();
    await page.getByRole("button", { name: "Rename Minor blues in B", exact: true }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("   ");
    await name.press("Enter");
    await expect(page.getByText("Give it a name.")).toBeVisible();
    // The same words are not said again above the list.
    await expect(page.getByRole("alert")).toHaveCount(0);
    await name.press("Escape");
    await expect(open(page, "Minor blues in B")).toBeVisible();
    await expect(page.getByRole("button", { name: "More for Minor blues in B", exact: true })).toBeFocused();
  });

  test("Escape in a row's actions closes them and goes back to More", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    const more = page.getByRole("button", { name: "More for Minor blues in B", exact: true });
    await more.click();
    await page.getByRole("button", { name: "Export Minor blues in B", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    await expect(page.getByRole("button", { name: "Export Minor blues in B", exact: true })).toHaveCount(0);
  });

  test("says how many items match, politely and after a short pause, when the search or the kind changes", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
    await withSession(page, (s) => void s.explore.commands.saveLens("Morning box"));
    await expect(listStatus(page)).toHaveText("");
    const box = page.getByRole("searchbox", { name: "Search" });
    await box.pressSequentially("drop", { delay: 40 });
    // Not on each key: one line when the typing has paused.
    await expect(listStatus(page)).toHaveText("1 result", { timeout: 4000 });
    await box.fill("zzzz");
    await expect(listStatus(page)).toHaveText("No results", { timeout: 4000 });
    await box.fill("");
    await expect(listStatus(page)).toHaveText("2 results", { timeout: 4000 });
    await expect(listStatus(page)).toHaveAttribute("role", "status");
  });

  test("the focus ring of every button of a row is whole, although the rows are skipped off screen", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2", "seven-string"] });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await page.getByRole("button", { name: "More for Drop D capo 2", exact: true }).click();
    await expect(items(page).first()).toHaveCSS("content-visibility", "auto");
    const cut: string[] = [];
    for (const name of ["Play Drop D capo 2", "More for Drop D capo 2", "Rename Drop D capo 2", "Export Drop D capo 2", "Delete Drop D capo 2", "Play Minor blues in B", "More for Seven-string"]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.focus();
      // Arrive by the keyboard, so that the ring is the one a keyboard user sees.
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      cut.push(
        ...(await button.evaluate((el, label) => {
          const style = getComputedStyle(el);
          const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
          const row = el.closest("li");
          if (row === null || style.outlineStyle === "none") return [`${label}: no ring`];
          // What a row paints is its padding box: that is where content-visibility cuts.
          const r = row.getBoundingClientRect();
          const box = { top: r.top + row.clientTop, left: r.left + row.clientLeft, bottom: r.top + row.clientTop + row.clientHeight, right: r.left + row.clientLeft + row.clientWidth };
          const b = el.getBoundingClientRect();
          const sides: string[] = [];
          if (b.top - reach < box.top - 0.5) sides.push("top");
          if (b.left - reach < box.left - 0.5) sides.push("left");
          if (b.bottom + reach > box.bottom + 0.5) sides.push("bottom");
          if (b.right + reach > box.right + 0.5) sides.push("right");
          return sides.map((side) => `${label}: ring cut at the ${side}`);
        }, name)),
      );
    }
    expect(cut).toEqual([]);
  });

  test("text on a row stays readable when the pointer is over it", async ({ page }) => {
    await scenario(page, "list");
    const contrast = async (): Promise<number> =>
      page.evaluate(() => {
        const channel = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const luminance = (css: string): number => {
          const m = /rgba?\(([^)]+)\)/.exec(css);
          const [r = 0, g = 0, b = 0] = (m?.[1] ?? "0 0 0").split(/[ ,/]+/).map((x) => parseFloat(x) / 255);
          return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        };
        const open = document.querySelector<HTMLElement>(".lib-row .lib-name");
        if (open === null) return 0;
        // What is behind the text: the first background that is not clear, up the page.
        let behind: Element | null = open;
        let paint = "rgb(229, 226, 218)";
        for (; behind !== null; behind = behind.parentElement) {
          const c = getComputedStyle(behind).backgroundColor;
          if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
            paint = c;
            break;
          }
        }
        const bg = luminance(paint);
        let worst = 21;
        for (const el of open.querySelectorAll<HTMLElement>("*")) {
          if ((el.textContent ?? "").trim() === "" || el.children.length > 0) continue;
          const fg = luminance(getComputedStyle(el).color);
          const [hi, lo] = fg > bg ? [fg, bg] : [bg, fg];
          worst = Math.min(worst, (hi + 0.05) / (lo + 0.05));
        }
        return worst;
      });
    expect(await contrast()).toBeGreaterThanOrEqual(4.5);
    // The title is text now: the pointer over its verb leaves it as readable as before.
    await page.locator("[data-row-verb]").first().hover();
    expect(await contrast()).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe("adding a file", () => {
  test("shows the format, the tracks and how far to trust it, then adds it on Add", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await choose(page, file("Bends and trouble.atex", OPEN_BENDS));
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("heading", { name: "Bends and trouble.atex" })).toBeVisible();
    await expect(panel(page).getByText("alphaTex")).toBeVisible();
    await expect(panel(page).getByText(/Guitar\W+6 strings, E A D G B E/)).toBeVisible();
    await expect(panel(page).getByText("3 places")).toBeVisible();
    await expect(panel(page).getByText("bars 1, 2 and 3")).toBeVisible();
    await expect(lib(page)).toHaveScreenshot("import.png", SNAPSHOT);
    expect(await total(page)).toBe(1);
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    expect(await total(page)).toBe(2);
    await expect(page.locator(".op-note")).toContainText("Added Bends and trouble to your songs");
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await page.goto("/#/library");
    await expect(open(page, "Bends and trouble")).toBeVisible();
    await expect(page.locator("[data-warning]")).toHaveCount(1);
  });

  test("lets the player choose the track to play", async ({ page }) => {
    await openApp(page);
    await choose(page, file("Two parts.atex", TWO_TRACKS));
    const lead = panel(page).getByRole("radio", { name: /Lead/ });
    const bass = panel(page).getByRole("radio", { name: /Bass/ });
    await expect(lead).toBeChecked();
    await bass.check();
    await expect(bass).toBeChecked();
    await expect(panel(page).getByText(/Bass\W+4 strings, E A D G/)).toBeVisible();
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    expect(await total(page)).toBe(1);
  });

  test("cancels and leaves the library as it was", async ({ page }) => {
    await openApp(page);
    await choose(page, file("Two parts.atex", TWO_TRACKS));
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await total(page)).toBe(0);
  });

  test("says what is wrong with a file that cannot be read, and adds nothing", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await choose(page, file("holiday.txt", "this is not a score"));
    await expect(panel(page).getByText("This is not a guitar score file.")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(panel(page).getByText("Nothing was added to your songs.")).toBeVisible();
    expect(await total(page)).toBe(1);
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(items(page)).toHaveCount(1);
  });

  test("takes several files one after another", async ({ page }) => {
    await openApp(page);
    await choose(page, file("one.atex", fixture("blues-12bar-bm")), file("two.txt", "not a score"), file("three.atex", TWO_TRACKS));
    // The first has nothing to warn about: it is added at once, and the Library stays.
    await expect(panel(page).getByText("File 2 of 3")).toBeVisible();
    await expect(page).toHaveURL(/#\/library$/);
    await expect(panel(page).getByText("Nothing was added to your songs.")).toBeVisible();
    await panel(page).getByRole("button", { name: "Close" }).click();
    // The third has a warning: it stops at the panel, whose button does not open it, because it is one of several.
    await expect(panel(page).getByText("File 3 of 3")).toBeVisible();
    await panel(page).getByRole("button", { name: "Add to your songs" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(items(page)).toHaveCount(2);
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.locator(".op-note")).toContainText("Added 2 files to your songs");
  });

  test("a single file with nothing to warn about is added and opened in Play; Undo takes it out and comes back", async ({ page }) => {
    await openApp(page);
    // One track to play: nothing to ask, so it is added at once (a file with more than one stops at the panel, UX-13a).
    await choose(page, file("Clean.atex", CLEAN_TWO.replace(/\\track "Bass"[\s\S]*$/, "")));
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.locator(".op-note")).toContainText("Added Two parts to your songs");
    expect(await total(page)).toBe(1);
    await page.locator(".op-note").getByRole("button", { name: /^Undo/ }).click();
    await expect(page).toHaveURL(/#\/library$/);
    expect(await total(page)).toBe(0);
  });

  test("several files with nothing to warn about are added together, nothing opens, and one note counts them", async ({ page }) => {
    await openApp(page);
    await choose(page, file("a.atex", fixture("blues-12bar-bm")), file("b.atex", CLEAN_TWO));
    await expect(items(page)).toHaveCount(2);
    await expect(page).toHaveURL(/#\/library$/);
    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator(".op-note")).toContainText("Added 2 files to your songs");
    await page.locator(".op-note").getByRole("button", { name: /^Undo/ }).click();
    expect(await total(page)).toBe(0);
  });

  test("lets the rest of a run be dropped", async ({ page }) => {
    await openApp(page);
    await choose(page, file("one.atex", OPEN_BENDS), file("two.atex", TWO_TRACKS), file("three.atex", OPEN_BENDS));
    await panel(page).getByRole("button", { name: "Cancel the other 2" }).click();
    await expect(panel(page).getByText("File 1 of 3")).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    expect(await total(page)).toBe(1);
  });

  test("takes a file dropped anywhere on the page, and says so while it is over", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(["x"], "x.atex"));
      document.body.dispatchEvent(new DragEvent("dragenter", { dataTransfer: data, bubbles: true, cancelable: true }));
    });
    await expect(page.getByText("Drop to add")).toBeVisible();
    await dropOnPage(page, [{ name: "Two parts.atex", text: TWO_TRACKS }]);
    await expect(panel(page).getByRole("heading", { name: "Two parts.atex" })).toBeVisible();
    await expect(page.getByText("Drop to add")).toHaveCount(0);
  });

  test("shows a file that is still being read, and lets the player give up", async ({ page }) => {
    await openApp(page);
    await withSession(page, (s) => void s.library.commands.importFile({ name: "Complete works.gp", size: 1, arrayBuffer: () => new Promise<ArrayBuffer>(() => undefined) }));
    await expect(panel(page).getByRole("heading", { name: "Complete works.gp" })).toBeVisible();
    await expect(panel(page).getByRole("progressbar", { name: "Reading the file" })).toBeVisible();
    await expect(panel(page).getByText("Still reading. Large files take a while.")).toBeVisible({ timeout: 6000 });
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test("a file with no guitar track says so", async ({ page }) => {
    await scenario(page, "no-guitar-track");
    await expect(panel(page).getByText(/no guitar track/i)).toBeVisible();
    await expect(panel(page).getByText("Nothing was added to your songs.")).toBeVisible();
  });

  test("hundreds of issues come as a few entries, under a summary of how far to trust the track", async ({ page }) => {
    await openApp(page);
    await withSession(page, async (s, text) => (await s.library.commands.importFile(new File([text], "x.atex"))).ok, fixture("blues-12bar-bm").toString("utf8"));
    await scenario(page, "big-report");
    const groups = await panel(page).locator("[data-issue]").count();
    expect(groups).toBeGreaterThanOrEqual(3);
    expect(groups).toBeLessThanOrEqual(12);
    await expect(panel(page).getByText(/step through/i)).toBeVisible();
    await expect(panel(page).getByText(/\d+ places/).first()).toBeVisible();
    await expect(lib(page)).toHaveScreenshot("import-report.png", SNAPSHOT);
  });
});

test.describe("when nothing can be saved", () => {
  test("says so above the list", async ({ page }) => {
    await scenario(page, "storage-notice");
    await expect(lib(page).getByText("This browser is not letting Guitar Tutor save.", { exact: false })).toBeVisible();
    await expect(lib(page)).toHaveScreenshot("storage.png", SNAPSHOT);
  });
});

test.describe("the progression builder", () => {
  const builder = (page: Page): Locator => page.getByRole("button", { name: "Progression builder" });
  const lane = (page: Page): Locator => page.getByRole("list", { name: "Chords in order" }).getByRole("listitem");
  /** What the lane says about what just happened. */
  const laneStatus = (page: Page): Locator => page.locator(".lib-lane-section [role=status]");
  const grip = (page: Page, chord: string): Locator => page.getByRole("button", { name: new RegExp(`^Move ${chord}, chord \\d+ of \\d+$`) });
  const names = async (page: Page): Promise<string[]> => lane(page).evaluateAll((els) => els.map((e) => e.querySelector("[data-part=chord-name]")?.textContent ?? ""));

  test("builds a line of chords from a preset, with voicings, bars and scales", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await withSession(page, (s) => s.library.commands.setProgressionKey({ letter: "G", accidental: 0 }, "ionian"));
    await builder(page).click();
    await expect(page.getByRole("heading", { level: 1, name: "Progression builder" })).toBeVisible();
    await expect(page.getByText("No chords yet. Choose a chord above, or start from a preset.")).toBeVisible();
    await page.getByRole("button", { name: "G I, add to the progression", exact: true }).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await expect(lane(page)).toHaveCount(4);
    expect(await names(page)).toEqual(["G", "D", "Em", "C"]);
    await expect(lane(page).first().locator("[data-part=count]")).toHaveText(/\d+ of \d+/);
    await expect(lane(page).first().locator("[data-part=scale]").first()).toBeVisible();

    await lane(page).nth(1).getByRole("button", { name: "Plus, more bars for D, chord 2 of 4" }).click();
    await expect(lane(page).nth(1).locator("[data-part=bars]")).toHaveText("2 bars");
    await expect(page.getByText("5 bars, 4 chords")).toBeVisible();

    const lock = lane(page).nth(2).getByRole("checkbox", { name: /^Lock voicing for Em, chord 3 of 4, (on|off)$/ });
    await expect(lock).not.toBeChecked();
    const place = lane(page).nth(2).locator("[data-part=count]");
    const before = await place.textContent();
    await lane(page).nth(2).getByRole("button", { name: "Next voicing for Em, chord 3 of 4" }).click();
    await expect(lock).toBeChecked();
    await expect(place).not.toHaveText(before ?? "");
    await expect(place).toHaveText(/\d+ of \d+/);
    await lock.uncheck();
    await expect(lock).not.toBeChecked();
    await expect(page.locator(".lib")).toHaveScreenshot("builder.png", SNAPSHOT);
  });

  test("reorders with the arrow keys, and says where the chord went", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    for (const chord of ["Am", "F", "C", "G"]) await page.getByRole("textbox", { name: "Add another chord" }).fill(chord).then(() => page.getByRole("button", { name: "Add", exact: true }).click());
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
    const am = grip(page, "Am");
    await am.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect(await names(page)).toEqual(["F", "C", "Am", "G"]);
    await expect(am).toBeFocused();
    await expect(am).toHaveAccessibleName("Move Am, chord 3 of 4");
    // Not every <output> on the page: only the one that speaks of moves.
    await expect(page.locator("[role=status]", { hasText: "is now chord" })).toHaveText("Am is now chord 3 of 4.");
    await page.keyboard.press("Home");
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
    await page.keyboard.press("ArrowLeft");
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
    await expect(laneStatus(page)).toHaveText("Am is already the first chord.");
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect(laneStatus(page)).toHaveText("Am is already the last chord.");
  });

  test("reorders by dragging a chord", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    for (const chord of ["Am", "F", "C", "G"]) await page.getByRole("textbox", { name: "Add another chord" }).fill(chord).then(() => page.getByRole("button", { name: "Add", exact: true }).click());
    const from = await grip(page, "Am").boundingBox();
    const last = await lane(page).nth(3).boundingBox();
    if (from === null || last === null) throw new Error("not drawn");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width * 0.8, last.y + last.height / 2, { steps: 12 });
    await page.mouse.up();
    expect(await names(page)).toEqual(["F", "C", "G", "Am"]);
    // Nothing moves when the chord is dropped where it was.
    await settled(page);
    const again = await grip(page, "F").boundingBox();
    if (again === null) throw new Error("not drawn");
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2 + 6, again.y + again.height / 2, { steps: 3 });
    await page.mouse.up();
    expect(await names(page)).toEqual(["F", "C", "G", "Am"]);
  });

  for (const less of [false, true]) {
    test(`chords ${less ? "change places at once for a player who asks for less motion" : "glide to their new places, but not from the arrow keys"} (04 section 7)`, async ({ page }) => {
      if (less) await page.emulateMedia({ reducedMotion: "reduce" });
      await openApp(page, { hash: "#/saved" });
      await builder(page).click();
      for (const chord of ["Am", "F", "C"]) await page.getByRole("textbox", { name: "Add another chord" }).fill(chord).then(() => page.getByRole("button", { name: "Add", exact: true }).click());
      await page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as { __glided: string[] }).__glided = log;
        const animate = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          log.push(this.querySelector("[data-part=chord-name]")?.textContent ?? "?");
          return animate.apply(this, args);
        };
      });
      const glided = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __glided: string[] }).__glided.splice(0).sort());
      await page.getByRole("button", { name: "Later: Am, chord 1 of 3" }).click();
      expect(await names(page)).toEqual(["F", "Am", "C"]);
      expect(await glided(), "the two that change places").toEqual(less ? [] : ["Am", "F"]);
      await grip(page, "Am").focus();
      await page.keyboard.press("ArrowRight");
      expect(await names(page)).toEqual(["F", "C", "Am"]);
      expect(await glided(), "the arrow keys move at once").toEqual([]);
    });
  }

  test("takes a chord that is typed, and says what is wrong with one that is not a chord", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    const box = page.getByRole("textbox", { name: "Add another chord" });
    await box.fill("Q9");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(/Q9.*not a chord/)).toBeVisible();
    await expect(box).toHaveAttribute("aria-invalid", "true");
    await box.fill("Am7");
    await box.press("Enter");
    expect(await names(page)).toEqual(["Am7"]);
    await expect(box).toHaveValue("");
  });

  test("changes the key, and the chords on offer follow", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByLabel("Key", { exact: true }).selectOption({ label: "D" });
    await page.getByLabel("Mode", { exact: true }).selectOption({ label: "Major" });
    await expect(page.getByRole("button", { name: "D I, add to the progression", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "A V, add to the progression", exact: true })).toBeVisible();
  });

  const circle = (page: Page): Locator => page.getByRole("group", { name: "Circle of fifths" });
  const wedge = (page: Page, name: string): Locator => circle(page).getByRole("button", { name, exact: true });

  test("adds chords and moves the key on the circle of fifths, by mouse", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await wedge(page, "F major, bVI, add to the progression").click();
    await wedge(page, "B diminished, ii°, add to the progression").click();
    expect(await names(page)).toEqual(["F", "Bdim"]);
    await expect(laneStatus(page)).toHaveText("Added Bdim. 2 chords.");
    await wedge(page, "D major, move to this key").click();
    await expect(laneStatus(page)).toHaveText("Moved to D major.");
    await expect(page.getByLabel("Key", { exact: true }).locator("option:checked")).toHaveText("D");
    await expect(page.getByLabel("Mode", { exact: true }).locator("option:checked")).toHaveText("Major");
    await expect(wedge(page, "D major, I, add to the progression")).toBeFocused();
    expect(await names(page)).toEqual(["F", "Bdim"]);
    // The narrowest wedge (the diminished ring) still holds a pointer target of 24 px.
    const drawn = await circle(page).boundingBox();
    expect(drawn?.width).toBeGreaterThanOrEqual(320);
  });

  test("works the circle of fifths from the keyboard", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByRole("button", { name: "Add", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(wedge(page, "A minor, i, add to the progression")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(wedge(page, "E minor, v, add to the progression")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(wedge(page, "G major, bVII, add to the progression")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    expect(await names(page)).toEqual(["G", "G"]);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(laneStatus(page)).toHaveText("Moved to D major.");
    await expect(wedge(page, "D major, I, add to the progression")).toBeFocused();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await expect(wedge(page, "B minor, vi, add to the progression")).toBeFocused();
    // One stop: Tab leaves the circle.
    await page.keyboard.press("Tab");
    expect(await circle(page).evaluate((c) => c.contains(document.activeElement))).toBe(false);
    await page.keyboard.press("Shift+Tab");
    await expect(wedge(page, "D major, I, add to the progression")).toBeFocused();
  });

  test("folds the circle of fifths away in a low window", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await expect(circle(page)).toBeHidden();
    await page.locator("summary", { hasText: "Circle of fifths" }).click();
    await expect(circle(page)).toBeVisible();
    expect(await offenders(page)).toEqual([]);
  });

  test("saves under a name and shows it in the list; opens in the player", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await page.getByRole("textbox", { name: "Name" }).fill("My pop line");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(open(page, "My pop line")).toBeVisible();
    // The shell's notice says it; the screen does not say it a second time.
    await expect(page.locator(".op-toast")).toContainText("Saved My pop line");
    await expect(listStatus(page)).toHaveText("");
    await expect(open(page, "My pop line")).toBeFocused();
    await builder(page).click();
    await page.getByRole("button", { name: "Play it" }).click();
    await expect(page).toHaveURL(/#\/play$/);
  });

  test("clears the chords, and goes back to the list", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await expect(lane(page)).toHaveCount(4);
    await page.getByRole("button", { name: "Clear all chords" }).click();
    await page.getByRole("button", { name: "Yes, clear all 4 chords" }).click();
    await expect(lane(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Back to the list" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Saved practice" })).toBeVisible();
  });

  test("holds one chord and thirty-two, without breaking the page", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByRole("textbox", { name: "Add another chord" }).fill("Am");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(lane(page)).toHaveCount(1);
    expect(await offenders(page)).toEqual([]);
    await withSession(page, (s) => {
      for (let i = 0; i < 31; i++) s.library.commands.addChord(["G", "Em", "C", "D"][i % 4] ?? "G");
    });
    await expect(lane(page)).toHaveCount(32);
    expect(await offenders(page)).toEqual([]);
    await expect(page.getByText("32 bars, 32 chords")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
    await lane(page).nth(31).scrollIntoViewIfNeeded();
    await expect(lane(page).nth(31).getByRole("button", { name: "Remove C, chord 32 of 32" })).toBeVisible();
  });
});

test.describe("where the focus goes, and what is said", () => {
  const builder = (page: Page): Locator => page.getByRole("button", { name: "Progression builder" });
  const lane = (page: Page): Locator => page.getByRole("list", { name: "Chords in order" }).getByRole("listitem");
  const laneStatus = (page: Page): Locator => page.locator(".lib-lane-section [role=status]");
  const names = async (page: Page): Promise<string[]> => lane(page).evaluateAll((els) => els.map((e) => e.querySelector("[data-part=chord-name]")?.textContent ?? ""));
  const typeChords = async (page: Page, chords: string[]): Promise<void> => {
    for (const chord of chords) {
      await page.getByRole("textbox", { name: "Add another chord" }).fill(chord);
      await page.getByRole("button", { name: "Add", exact: true }).click();
    }
  };

  test("files added without a confirm never leave the focus on the page body: it lands on a row's verb", async ({ page }) => {
    await openApp(page);
    await choose(page, file("a.atex", fixture("blues-12bar-bm")), file("b.atex", CLEAN_TWO));
    await expect(items(page)).toHaveCount(2);
    await expect(page.locator(".op-note")).toContainText("Added 2 files to your songs");
    const where = async (): Promise<string> =>
      page.evaluate(() => {
        const a = document.activeElement;
        return a === null || a === document.body ? "body" : a.hasAttribute("data-row-verb") ? "row verb" : (a.getAttribute("data-add-file") ?? "") === "" ? `other ${a.tagName}` : "add file";
      });
    await expect.poll(where).toMatch(/row verb|add file/);
  });

  test("moving between the list and the builder puts the focus on the heading, and back on the button", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await expect(page.getByRole("heading", { level: 1, name: "Progression builder" })).toBeFocused();
    await page.getByRole("button", { name: "Back to the list" }).click();
    await expect(builder(page)).toBeFocused();
    await expect(page.getByRole("heading", { level: 1, name: "Saved practice" })).toBeVisible();
  });

  test("a saved progression is announced, and the focus is on its row", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".op-toast")).toContainText("Saved ");
    await expect(listStatus(page)).toHaveText("");
    await expect(items(page).first().getByRole("button", { name: /^(Play|Practice|Open) / })).toBeFocused();
  });

  test("a chord is moved earlier or later with buttons, and each end says so", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await typeChords(page, ["Am", "F", "C"]);
    const button = (name: string): Locator => page.getByRole("button", { name, exact: true });
    // As large as the density asks: 44 px on touch, 32 px tall with a mouse (6.1 rule 6, DX-02).
    const least = await leastTarget(page);
    for (const target of [button("Earlier: Am, chord 1 of 3"), button("Later: C, chord 3 of 3")]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(least.down);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(least.across);
    }
    // A button that cannot move the chord is still a button: it answers, so that the click is forced past the check for a disabled one.
    await button("Earlier: Am, chord 1 of 3").click({ force: true });
    await expect(laneStatus(page)).toHaveText("Am is already the first chord.");
    expect(await names(page)).toEqual(["Am", "F", "C"]);
    await button("Later: Am, chord 1 of 3").click();
    expect(await names(page)).toEqual(["F", "Am", "C"]);
    await expect(laneStatus(page)).toHaveText("Am is now chord 2 of 3.");
    await expect(button("Later: Am, chord 2 of 3")).toBeFocused();
    await button("Later: Am, chord 2 of 3").click();
    await button("Later: Am, chord 3 of 3").click({ force: true });
    await expect(laneStatus(page)).toHaveText("Am is already the last chord.");
    expect(await names(page)).toEqual(["F", "C", "Am"]);
  });

  test("Remove goes on to the next chord, or the heading of the lane, and says what is left", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await typeChords(page, ["Am", "F", "C"]);
    await page.getByRole("button", { name: "Remove F, chord 2 of 3", exact: true }).click();
    await expect(laneStatus(page)).toHaveText("Removed F. 2 chords left.");
    expect(await names(page)).toEqual(["Am", "C"]);
    await expect(page.getByRole("button", { name: "Move C, chord 2 of 2", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Remove C, chord 2 of 2", exact: true }).click();
    await expect(laneStatus(page)).toHaveText("Removed C. 1 chord left.");
    await expect(page.getByRole("button", { name: "Move Am, chord 1 of 1", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Remove Am, chord 1 of 1", exact: true }).click();
    await expect(laneStatus(page)).toHaveText("Removed Am. No chords left.");
    await expect(page.locator("[data-lane-heading]")).toBeFocused();
  });

  test("Clear asks first, in place, and then the focus is on the palette", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await typeChords(page, ["Am", "F", "C", "G", "Em"]);
    const clear = page.getByRole("button", { name: "Clear all chords", exact: true });
    await clear.click();
    await expect(page.getByRole("group", { name: "Clear all 5 chords?" })).toBeVisible();
    await expect(lane(page)).toHaveCount(5);
    await page.keyboard.press("Escape");
    await expect(clear).toBeFocused();
    await expect(lane(page)).toHaveCount(5);
    await clear.click();
    await page.getByRole("button", { name: "No, keep them" }).click();
    await expect(clear).toBeFocused();
    await clear.click();
    await page.getByRole("button", { name: "Yes, clear all 5 chords" }).click();
    await expect(lane(page)).toHaveCount(0);
    await expect(laneStatus(page)).toHaveText("Cleared all chords.");
    await expect(page.getByRole("list", { name: "Chords of this key" }).getByRole("button").first()).toBeFocused();
  });

  test("bars, voicings, locks, added chords and presets are said by the lane, once each", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await withSession(page, (s) => s.library.commands.setProgressionKey({ letter: "G", accidental: 0 }, "ionian"));
    await builder(page).click();
    // Count what the region is told: its text is replaced for each event.
    await page.evaluate(() => {
      const region = document.querySelector(".lib-lane-section [role=status]");
      const log: string[] = [];
      (window as unknown as { __said: string[] }).__said = log;
      if (region === null) return;
      new MutationObserver(() => {
        const text = (region.textContent ?? "").trim();
        if (text !== "") log.push(text);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    });
    const said = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
    await page.getByRole("button", { name: "G I, add to the progression", exact: true }).click();
    await expect(laneStatus(page)).toHaveText("Added G. 1 chord.");
    await page.getByRole("button", { name: "Plus, more bars for G, chord 1 of 1", exact: true }).click();
    await expect(laneStatus(page)).toHaveText("G, 2 bars.");
    await page.getByRole("button", { name: "Next voicing for G, chord 1 of 1", exact: true }).click();
    await expect(laneStatus(page)).toHaveText(/^G, voicing \d+ of \d+, locked\.$/);
    await page.getByRole("checkbox", { name: /^Lock voicing for G, chord 1 of 1, (on|off)$/ }).uncheck();
    await expect(laneStatus(page)).toHaveText("G, voicing unlocked.");
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await expect(laneStatus(page)).toHaveText("Four-chord pop (I, V, vi, IV): 4 chords.");
    expect(await said()).toEqual(["Added G. 1 chord.", "G, 2 bars.", expect.stringMatching(/^G, voicing \d+ of \d+, locked\.$/), "G, voicing unlocked.", "Four-chord pop (I, V, vi, IV): 4 chords."]);
  });

  test("the file in hand has one status region, which says what is read, what was read, and what was added", async ({ page }) => {
    await openApp(page);
    await expect(importStatus(page)).toHaveAttribute("role", "status");
    await expect(importStatus(page)).toHaveText("");
    await choose(page, file("one.atex", OPEN_BENDS), file("two.atex", TWO_TRACKS));
    await expect(importStatus(page)).toHaveText(/^File 1 of 2\. Read one\.atex: alphaTex, 1 track, /);
    await expect(panel(page).getByRole("heading", { name: "one.atex" })).toBeFocused();
    await panel(page).getByRole("button", { name: "Add to your songs" }).click();
    await expect(panel(page).getByRole("heading", { name: "two.atex" })).toBeFocused();
    await expect(importStatus(page)).toHaveText(/^File 2 of 2\. Read two\.atex: alphaTex, 2 tracks, /);
    await panel(page).getByRole("button", { name: "Add to your songs" }).click();
    // The note from the session says that they were added; the screen says nothing more.
    await expect(page.locator(".op-note")).toContainText("Added 2 files to your songs");
    await expect(importStatus(page)).toHaveText("");
    await expect(open(page, "Two parts")).toBeFocused();
  });

  test("a file that is still being read is said to be, and a failure and a cancel are said", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(page, (s) => void s.library.commands.importFile({ name: "Complete works.gp", size: 12_400_000, arrayBuffer: () => new Promise<ArrayBuffer>(() => undefined) }));
    await expect(importStatus(page)).toHaveText("Reading Complete works.gp.");
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(importStatus(page)).toHaveText("Canceled Complete works.gp. Nothing was added.");
    await expect(page.getByRole("button", { name: "Add a file" })).toBeFocused();
    await choose(page, file("holiday.txt", "this is not a score"));
    // The heading, which has the focus, says which file; the line says what is wrong.
    await expect(importStatus(page)).toHaveText(/^Could not be added\. This is not a guitar score file\./);
    await expect(panel(page).getByRole("heading", { name: "holiday.txt" })).toBeFocused();
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Add a file" })).toBeFocused();
    // Closing a file that failed is not cancelling it.
    await expect(importStatus(page)).toHaveText("");
  });

  test("a file that cannot be read is told once: by the line, with the heading under the focus, and no alert", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    const told = await record(page, "[data-import-status]");
    await choose(page, file("holiday.txt", "this is not a score"));
    await expect(panel(page).getByRole("heading", { name: "holiday.txt" })).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect((await told()).filter((t) => /not be added/i.test(t))).toHaveLength(1);
  });

  test("words about a file are never left over for the next one", async ({ page }) => {
    await openApp(page);
    await withSession(page, (s) => void s.library.commands.importFile({ name: "a.gp", size: 1000, arrayBuffer: () => new Promise<ArrayBuffer>(() => undefined) }));
    await expect(importStatus(page)).toHaveText("Reading a.gp.");
    const told = await record(page, "[data-import-status]");
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(importStatus(page)).toHaveText("Canceled a.gp. Nothing was added.");
    await choose(page, file("b.atex", OPEN_BENDS));
    await expect(importStatus(page)).toHaveText(/^Read b\.atex/);
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    const log = await told();
    expect(log.filter((t) => t.includes("Canceled"))).toHaveLength(1);
    expect(log.findIndex((t) => t.startsWith("Read b.atex"))).toBeGreaterThan(log.findIndex((t) => t.includes("Canceled")));
  });

  test("choosing another file after one failed does not make it file 2 of 2", async ({ page }) => {
    await openApp(page);
    await choose(page, file("holiday.txt", "this is not a score"));
    await expect(panel(page).getByRole("button", { name: "Close" })).toBeVisible();
    await panel(page).locator('input[type="file"]').setInputFiles(file("b.atex", OPEN_BENDS));
    await expect(importStatus(page)).toHaveText(/^Read b\.atex/);
    await expect(panel(page).locator(".lib-place")).toHaveCount(0);
  });

  test("a rename that is refused twice with the same words says them again", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.getByRole("button", { name: "More for Minor blues in B", exact: true }).click();
    await page.getByRole("button", { name: "Rename Minor blues in B", exact: true }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("   ");
    await name.press("Enter");
    await expect(page.getByText("Give it a name.")).toBeVisible();
    // The first time, the box's own live note says it; the box does not change when it is refused again.
    await expect(listStatus(page)).toHaveText("");
    await name.press("Enter");
    await expect(listStatus(page)).toHaveText("Give it a name.");
  });

  test("deleted items that share a title have Undo buttons that are told apart", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await withSession(page, async (s) => {
      for (let i = 0; i < 3; i++) s.explore.commands.saveLens("Same");
      for (const row of s.library.getState().rows) await s.library.commands.deleteItem(row.id);
    });
    const undo = page.getByRole("list", { name: "Deleted items" }).getByRole("button");
    await expect(undo).toHaveCount(3);
    const names = await undo.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
    expect(new Set(names).size).toBe(3);
    for (const n of names) expect(n.startsWith("Undo deleting Same")).toBe(true);
  });

  test("the list says that it holds ten deleted items once it does, as text and not as an announcement", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await withSession(page, async (s) => {
      for (let i = 0; i < 11; i++) s.explore.commands.saveLens(`Gone ${String(i)}`);
      for (const row of s.library.getState().rows) await s.library.commands.deleteItem(row.id);
    });
    const line = page.getByText("The last 10 deleted items can be put back.");
    await expect(line).toBeVisible();
    await expect(line).not.toHaveAttribute("role", /.+/);
    await expect(line.locator("xpath=ancestor-or-self::*[@role='status' or @role='alert' or @aria-live]")).toHaveCount(0);
    await page.getByRole("list", { name: "Deleted items" }).getByRole("button").first().click();
    await expect(line).toHaveCount(0);
  });

  test("Save keeps the focus while it saves and after it fails, and the reason is tied to it", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    await withSession(page, (s) => {
      s.library.commands.saveProgression = async () => {
        await new Promise((done) => setTimeout(done, 400));
        return { ok: false, reason: "storage", message: "The browser would not keep it. Try again." };
      };
    });
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.focus();
    await save.press("Enter");
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await expect(save).toBeFocused();
    await expect(page.getByText("The browser would not keep it. Try again.")).toBeVisible();
    await expect(save).not.toHaveAttribute("aria-disabled", "true");
    await expect(save).toBeFocused();
    await expect(save).toHaveAccessibleDescription(/The browser would not keep it/);
  });

  test("Save, Open in player and Clear all chords say why not while there are no chords", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    for (const name of ["Save", "Play it", "Clear all chords"]) {
      const button = page.getByRole("button", { name, exact: true });
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toHaveAccessibleDescription(/chord/i);
    }
    // A press on one of them does nothing, and the focus stays.
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.focus();
    await save.press("Enter");
    await expect(save).toBeFocused();
    await expect(page.locator(".lib-lane-section")).toBeVisible();
    await typeChords(page, ["Am"]);
    for (const name of ["Save", "Play it", "Clear all chords"]) await expect(page.getByRole("button", { name, exact: true })).not.toHaveAttribute("aria-disabled", "true");
  });

  test("buttons that show a word or a sign are called by what a person says", async ({ page }) => {
    await openApp(page, { hash: "#/saved" });
    await builder(page).click();
    await typeChords(page, ["Am", "F"]);
    const cell = lane(page).first();
    await expect(cell.getByRole("button", { name: "Remove Am, chord 1 of 2", exact: true })).toHaveText("Remove");
    await expect(cell.getByRole("button", { name: "Plus, more bars for Am, chord 1 of 2", exact: true })).toHaveText("+");
    await expect(cell.getByRole("button", { name: "Minus, fewer bars for Am, chord 1 of 2", exact: true })).toHaveText("\u2212");
    // The order of the buttons in the page is the order they are seen in.
    const boxes = await cell.getByRole("button").evaluateAll((els) => els.map((e) => ({ name: e.getAttribute("aria-label") ?? "", ...(({ top, left }) => ({ top, left }))(e.getBoundingClientRect()) })));
    for (let i = 1; i < boxes.length; i++) {
      const [before, now] = [boxes[i - 1], boxes[i]];
      if (before === undefined || now === undefined) continue;
      expect(now.top > before.top - 1 || now.left >= before.left, `${now.name} after ${before.name}`).toBe(true);
    }
  });
  test("the storage notice is a status", async ({ page }) => {
    await scenario(page, "storage-notice");
    await expect(page.locator("[role=status]", { hasText: "This browser is not letting Guitar Tutor save." })).toHaveCount(1);
  });

  test("two items with one title are told apart in the names of their buttons", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(page, async (s, text) => {
      for (const artist of ["Ann", "Bo"]) {
        await s.library.commands.importFile(new File([`\\artist "${artist}"\n${text}`], "twin.atex"));
        await s.library.commands.acceptImport();
      }
    }, fixture("blues-12bar-bm").toString("utf8"));
    await expect(items(page)).toHaveCount(3);
    await expect(page.getByRole("button", { name: /^Play Minor blues in B by (Ann|Bo)$/ })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /^More for Minor blues in B by (Ann|Bo)$/ })).toHaveCount(2);
    // The one without an artist keeps the plain title: it is already told apart from the others.
    await expect(page.getByRole("button", { name: "More for Minor blues in B", exact: true })).toHaveCount(1);
  });
});

test.describe("text that is long, text that is big, and a window that is small", () => {
  const builder = (page: Page): Locator => page.getByRole("button", { name: "Progression builder" });
  const LONG_ARTIST = "The Extraordinarily Long Named Fixtures and Friends of the Orchestra";
  const LONG_TITLE = "A very long title that has to wrap onto several lines instead of ending in dots";

  async function longRows(page: Page): Promise<void> {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(
      page,
      async (s, [title, artist]) => {
        await s.library.commands.importFile(new File([`\\title "${title}"\n\\artist "${artist}"\n\\tempo 100\n\\track "Guitar"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n0.3.4 |`], "long.atex"));
        await s.library.commands.acceptImport();
        s.explore.commands.saveLens(`${title} (lens)`);
        s.shell.commands.dismissToast();
      },
      [LONG_TITLE, LONG_ARTIST],
    );
    await expect(items(page)).toHaveCount(2);
  }

  for (const [label, size, text] of [
    ["900 px at 200% text", { width: 900, height: 640 }, "200%"],
    ["1180 px at 200% text", { width: 1180, height: 820 }, "200%"],
    ["600 px", { width: 600, height: 640 }, "100%"],
  ] as const) {
    test(`titles, artists and the format of a row wrap and are not cut: ${label}`, async ({ page }) => {
      await page.setViewportSize(size);
      await longRows(page);
      await page.addStyleTag({ content: `html { font-size: ${text} !important; }` });
      await expect(page.locator(".lib-name").filter({ hasText: LONG_TITLE }).first()).toBeVisible();
      expect(await clipped(page)).toEqual([]);
      expect(await offenders(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });

    test(`the builder fits the window: ${label}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openApp(page, { hash: "#/saved" });
      await page.addStyleTag({ content: `html { font-size: ${text} !important; }` });
      await builder(page).click();
      await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
      const heading = page.getByRole("heading", { level: 1, name: "Progression builder" });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((h) => h.scrollWidth <= h.clientWidth + 1 && h.getBoundingClientRect().right <= document.documentElement.clientWidth + 1)).toBe(true);
      expect(await clipped(page)).toEqual([]);
      expect(await offenders(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  test("the format of a row is whole in the list scenario at 600 px and 200% text", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 640 });
    await page.goto("/#/harness");
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await scenario(page, "list", 600);
    expect(await clipped(page)).toEqual([]);
  });
});

test.describe("text from files", () => {
  const evil = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>\u202E\u2066 evil.gp5\u0007 ${"A".repeat(10_000)}`;
  const rtl = "\u05E9\u05DC\u05D5\u05DD \u05E2\u05D5\u05DC\u05DD ".repeat(40);

  test("never become markup, an address or a broken layout, in the list", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(
      page,
      async (s, names) => {
        for (const name of names) s.explore.commands.saveLens(name);
        const read = await s.library.commands.importFile(new File(["x"], `${names[0] ?? ""}.atex`));
        return read.ok;
      },
      [evil, rtl, "\u0000\u0001 control \u200B\u200F marks", `z${"\u0301".repeat(200)}`],
    );
    await withSession(page, (s) => {
      s.library.commands.cancelImport();
      s.shell.commands.dismissToast();
    });
    await page.goto("/#/saved");
    await expect(items(page)).toHaveCount(4);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.locator(".lib script, .lib img, .lib-row a[href]")).toHaveCount(0);
    expect(await offenders(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    const more = page.getByRole("button", { name: /^More for / });
    await expect(more).toHaveCount(4);
    for (let i = 0; i < 4; i++) await expect(more.nth(i)).toBeInViewport();
    const heights = await items(page).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(Math.max(...heights)).toBeLessThan(200);
    await expect(lib(page)).toHaveScreenshot("hostile.png", SNAPSHOT);
  });

  test("do not hide the buttons of a file that is being added", async ({ page }) => {
    await openApp(page);
    await choose(page, file(`${evil}.atex`, TWO_TRACKS), file(`${rtl}.atex`, "not a score"));
    await expect(panel(page)).toBeVisible();
    expect(await offenders(page)).toEqual([]);
    await expect(panel(page).getByRole("button", { name: "Add to your songs" })).toBeInViewport();
    await expect(panel(page).getByRole("button", { name: "Cancel", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test("give an exported file a name the computer will take", async ({ page }) => {
    await openApp(page);
    const hostileName = `..\\..\\etc/pass:wd*?"<>|\u202Egp5.atex`;
    await choose(page, file(hostileName, TWO_TRACKS));
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    await page.goto("/#/library");
    await withSession(page, (s) => s.explore.commands.saveLens("../../up/and\\away: *?.json"));
    // The browser tidies a download name itself: what counts is the name the app asks for.
    await page.evaluate(() => {
      const asked: string[] = [];
      (window as unknown as { __asked: string[] }).__asked = asked;
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement): void {
        asked.push(this.download);
      };
    });
    await page.getByRole("button", { name: /^More for Two parts/ }).click();
    await page.getByRole("button", { name: /^Export Two parts/ }).click();
    await page.evaluate(() => void (location.hash = "#/saved"));
    await page.getByRole("button", { name: /^More for \.\.\// }).click();
    await page.getByRole("button", { name: /^Export \.\.\// }).click();
    const asked = await page.evaluate(() => (window as unknown as { __asked: string[] }).__asked);
    expect(asked).toHaveLength(2);
    for (const name of asked) {
      const bad = [...name].filter((c) => c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) || /[\u202A-\u202E\u2066-\u2069]/.test(c));
      expect(bad, name).toEqual([]);
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(120);
      expect(name.startsWith('.'), name).toBe(false);
    }
    expect(asked[0]).toMatch(/\.atex$/);
    expect(asked[1]).toMatch(/\.json$/);
  });
});

test.describe("2,000 items", () => {
  test("list, search and scroll stay quick", async ({ page }) => {
    await openApp(page);
    await withSession(page, (s) => {
      for (let i = 0; i < 2000; i++) s.explore.commands.saveLens(`Lens ${String(i).padStart(4, "0")} in the key of E`);
      s.shell.commands.dismissToast();
    });
    // Away and back, to time the first drawing of the whole list.
    await page.goto("/#/practice");
    const drawn = await page.evaluate(async () => {
      const t0 = performance.now();
      location.hash = "#/saved";
      while (document.querySelectorAll(".lib [aria-label='Saved practice'] > li").length < 2000) await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    });
    expect(drawn, "ms to draw 2,000 rows").toBeLessThan(1500);

    const typed = await page.evaluate(async () => {
      const input = document.querySelector<HTMLInputElement>(".lib input[type=search]");
      if (input === null) throw new Error("no search box");
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      const times: number[] = [];
      for (const text of ["L", "Le", "Len", "Lens 19", "Lens 190", ""]) {
        const t0 = performance.now();
        set?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        times.push(performance.now() - t0);
      }
      return times;
    });
    // Development React draws every row twice, so this only catches a list that has become many times slower:
    // what a player gets is timed in built.spec.ts.
    expect(Math.max(...typed), "ms for one keystroke in the search box").toBeLessThan(600);

    const frames = await page.evaluate(async () => {
      const scroller = document.scrollingElement;
      if (scroller === null) throw new Error("no scroller");
      const gaps: number[] = [];
      let last = performance.now();
      const end = last + 1500;
      let top = 0;
      while (performance.now() < end) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        gaps.push(now - last);
        last = now;
        top += 40;
        scroller.scrollTop = top;
      }
      return gaps.sort((a, b) => a - b);
    });
    const median = frames[Math.floor(frames.length / 2)] ?? 0;
    const p95 = frames[Math.floor(frames.length * 0.95)] ?? 0;
    console.log(`2,000 rows: drawn in ${drawn.toFixed(0)} ms, keystroke ${Math.max(...typed).toFixed(0)} ms, scroll frames median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`);
    expect(median).toBeLessThan(18.5);
    expect(p95).toBeLessThan(34);
  });
});

test.describe("narrow sizes", () => {
  for (const [name, size] of [
    ["phone on its side", { width: 844, height: 390 }],
  ] as const) {
    test(`nothing is cut off on a ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
      await withSession(page, (s) => {
        s.explore.commands.saveLens("A lens with a rather long name, to see where it wraps on a narrow window");
        // Saving a lens raises the shell's notice: it is not what is looked at here.
        s.shell.commands.dismissToast();
      });
      await expect(items(page)).toHaveCount(2);
      // The shell's bar of places sticks to the window's foot: it would land in the middle of a tall picture.
      await page.addStyleTag({ content: ".shell-bottom { visibility: hidden !important; }" });
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);

      await choose(page, file("Bends and trouble.atex", OPEN_BENDS));
      await expect(panel(page)).toBeVisible();
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      await panel(page).getByRole("button", { name: "Cancel" }).click();

      await page.goto("/#/saved");
      await page.getByRole("button", { name: "Progression builder" }).click();
      await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
      await expect(page.getByRole("list", { name: "Chords in order" }).getByRole("listitem")).toHaveCount(4);
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
    });
  }
});

test.describe("at the stand", () => {
  test("every control is big enough for a finger, and the page does not scroll sideways", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    expect(await smallTargets(page)).toEqual([]);
    expect(await offenders(page)).toEqual([]);
    await page.goto("/#/saved");
    await page.getByRole("button", { name: "Progression builder" }).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I, V, vi, IV)" });
    expect(await smallTargets(page)).toEqual([]);
    expect(await offenders(page)).toEqual([]);
  });
});

test("a bookmark in a song's row opens it there, paused, and the search finds the song by it", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: ["blues-12bar-bm"] });
  await withSession(
    page,
    async (s, item) => {
      await s.play.commands.openItem(item);
      s.play.commands.addBookmark("Turnaround", { bar: 9 });
      s.play.commands.seekBar(1);
      s.shell.commands.openScreen("library");
    },
    id,
  );
  await page.getByRole("searchbox").fill("turnar");
  await expect(items(page)).toHaveCount(1);
  await page.getByRole("button", { name: /^Open .* at Turnaround, bar 9$/ }).click();
  await expect(page.locator(".play")).toBeVisible();
  await expect.poll(() => withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 9, playing: false });
});

test("a song's sections are in its row, and each opens it there, paused", async ({ page }) => {
  const bar = "7.2.4 9.3.4 7.3.4 9.4.4";
  const text = `\\title "Named"\n\\tempo 120\n\\section "Intro" ${[bar, bar, bar, bar, `\\section "Solo 1" ${bar}`, bar, bar, bar].join(" |\n")}`;
  await openApp(page);
  await withSession(
    page,
    async (s, file) => {
      await s.library.commands.importFile(new File([file], "named.atex"));
      const added = await s.library.commands.acceptImport("quiet");
      return added.ok ? (added.id ?? "") : "";
    },
    text,
  );
  await expect(page.getByRole("list", { name: "Sections of Named" }).getByRole("button")).toHaveCount(2);
  await page.getByRole("button", { name: "Open Named at Solo 1, bar 5" }).click();
  await expect(page.locator(".play")).toBeVisible();
  await expect.poll(() => withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 5, playing: false });
});
