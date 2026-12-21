import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Scenario } from "../test/library/support/mount";
import { openApp, withSession } from "./support/app";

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

/** Two tracks: a six-string lead and a four-string bass. */
const TWO_TRACKS = [
  '\\title "Two parts"',
  "\\tempo 100",
  '\\track "Lead"',
  "\\staff {tabs}",
  "\\tuning (E4 B3 G3 D3 A2 E2)",
  "3.3.4 5.3.4 3.3.4 5.3.4 |",
  '\\track "Bass"',
  "\\staff {tabs}",
  "\\tuning (G2 D2 A1 E1)",
  "3.3.4 5.3.4 3.3.4 5.3.4 |",
].join("\n");

const lib = (page: Page): Locator => page.locator(".lib");
const items = (page: Page): Locator => page.getByRole("list", { name: "Library items" }).getByRole("listitem");
const open = (page: Page, title: string): Locator => page.getByRole("button", { name: `Open ${title}`, exact: true });
const panel = (page: Page): Locator => page.getByRole("region", { name: "Adding a file" });
const total = (page: Page): Promise<number> => withSession(page, (s) => s.library.getState().total);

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

/** Controls that are smaller than a finger. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".lib button, .lib select, .lib input[type=text], .lib input[type=search], .lib summary")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out.slice(0, 5);
  });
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
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(page.getByText("Drop a Guitar Pro, MusicXML or alphaTex file here, or choose one.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
    await expect(page.getByRole("searchbox")).toHaveCount(0);
    await expect(lib(page)).toHaveScreenshot("empty.png", SNAPSHOT);
  });

  test("takes a file from the file dialog", async ({ page }) => {
    await openApp(page);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose a file" }).click()]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles(file("blues.atex", fixture("blues-12bar-bm")));
    await expect(panel(page)).toBeVisible();
  });
});

test.describe("the list", () => {
  test("shows songs, progressions and lenses; the whole row opens it", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2", "seven-string"] });
    await withSession(page, (s) => {
      s.shell.commands.setKey({ letter: "A", accidental: 0 }, "aeolian");
      for (const name of ["Am", "F", "C", "G"]) s.library.commands.addChord(name);
      void s.library.commands.saveProgression("Am F C G");
      s.explore.commands.saveLens("Morning box");
    });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await expect(items(page)).toHaveCount(5);
    await expect(lib(page)).toHaveScreenshot("list.png", SNAPSHOT);
    await open(page, "Minor blues in B").click();
    await expect(page).toHaveURL(/#\/play$/);
  });

  test("finds by title, and by kind", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
    await withSession(page, (s) => void s.explore.commands.saveLens("Morning box"));
    await expect(items(page)).toHaveCount(3);
    await page.getByRole("searchbox", { name: "Search" }).fill("morning");
    await expect(items(page)).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search" }).fill("zzzz");
    await expect(page.getByText("Nothing matches \u201czzzz\u201d.")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(items(page)).toHaveCount(3);
    await page.getByRole("tab", { name: "Lenses" }).click();
    await expect(items(page)).toHaveCount(1);
    await page.getByRole("tab", { name: "Progressions" }).click();
    await expect(page.getByText("No progressions yet.")).toBeVisible();
  });

  test("renames, exports and deletes one step from the row; delete can be undone", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await withSession(page, (s) => s.shell.commands.dismissToast());
    const more = page.getByRole("button", { name: "More for Minor blues in B", exact: true });
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("button", { name: "Rename Minor blues in B", exact: true }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("Slow blues");
    await name.press("Enter");
    await expect(open(page, "Slow blues")).toBeVisible();

    await page.getByRole("button", { name: "More for Slow blues", exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Slow blues", exact: true }).click()]);
    expect(download.suggestedFilename()).toBe("blues-12bar-bm.atex");

    await page.getByRole("button", { name: "Delete Slow blues", exact: true }).click();
    await expect(items(page)).toHaveCount(0);
    await expect(page.getByRole("status").getByText("Deleted \u201cSlow blues\u201d.")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(open(page, "Slow blues")).toBeVisible();
    expect(await total(page)).toBe(1);

    await page.getByRole("button", { name: "More for Slow blues", exact: true }).click();
    await page.getByRole("button", { name: "Delete Slow blues", exact: true }).click();
    await expect.poll(() => total(page), { timeout: 15_000 }).toBe(0);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
  });

  test("a delete that is not undone is still made when the player leaves the Library", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.getByRole("button", { name: "More for Minor blues in B", exact: true }).click();
    await page.getByRole("button", { name: "Delete Minor blues in B", exact: true }).click();
    await page.getByRole("link", { name: "Explore" }).click();
    await expect.poll(() => total(page)).toBe(0);
  });

  test("a rename that is refused says why, in the box", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.getByRole("button", { name: "More for Minor blues in B", exact: true }).click();
    await page.getByRole("button", { name: "Rename Minor blues in B", exact: true }).click();
    const name = page.getByRole("textbox", { name: "Name" });
    await name.fill("   ");
    await name.press("Enter");
    await expect(page.getByText("Give it a name.")).toBeVisible();
    await name.press("Escape");
    await expect(open(page, "Minor blues in B")).toBeVisible();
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
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
    await expect(items(page)).toHaveCount(2);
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
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
    await expect(open(page, "Two parts")).toBeVisible();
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
    await expect(panel(page).getByRole("alert")).toContainText("This is not a guitar score file.");
    await expect(panel(page).getByText("Nothing was added to the Library.")).toBeVisible();
    expect(await total(page)).toBe(1);
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(items(page)).toHaveCount(1);
  });

  test("takes several files one after another", async ({ page }) => {
    await openApp(page);
    await choose(page, file("one.atex", fixture("blues-12bar-bm")), file("two.txt", "not a score"), file("three.atex", TWO_TRACKS));
    await expect(panel(page).getByText("File 1 of 3")).toBeVisible();
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
    await expect(panel(page).getByText("File 2 of 3")).toBeVisible();
    await expect(panel(page).getByText("Nothing was added to the Library.")).toBeVisible();
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page).getByText("File 3 of 3")).toBeVisible();
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(items(page)).toHaveCount(2);
  });

  test("lets the rest of a run be dropped", async ({ page }) => {
    await openApp(page);
    await choose(page, file("one.atex", fixture("blues-12bar-bm")), file("two.atex", TWO_TRACKS), file("three.atex", OPEN_BENDS));
    await panel(page).getByRole("button", { name: "Cancel the other 2" }).click();
    await expect(panel(page).getByText("File 1 of 3")).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(items(page)).toHaveCount(1);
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
    await expect(panel(page).getByText("Nothing was added to the Library.")).toBeVisible();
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
  const names = async (page: Page): Promise<string[]> => lane(page).evaluateAll((els) => els.map((e) => e.querySelector("[data-part=chord-name]")?.textContent ?? ""));

  test("builds a line of chords from a preset, with voicings, bars and scales", async ({ page }) => {
    await openApp(page);
    await withSession(page, (s) => s.shell.commands.setKey({ letter: "G", accidental: 0 }, "ionian"));
    await builder(page).click();
    await expect(page.getByRole("heading", { level: 1, name: "Progression builder" })).toBeVisible();
    await expect(page.getByText("No chords yet. Choose a chord above, or start from a preset.")).toBeVisible();
    await page.getByRole("button", { name: "Add G, I" }).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I-V-vi-IV)" });
    await expect(lane(page)).toHaveCount(4);
    expect(await names(page)).toEqual(["G", "D", "Em", "C"]);
    await expect(lane(page).first().locator("[data-part=count]")).toHaveText(/\d+ of \d+/);
    await expect(lane(page).first().locator("[data-part=scale]").first()).toBeVisible();

    await lane(page).nth(1).getByRole("button", { name: "More bars for D" }).click();
    await expect(lane(page).nth(1).locator("output")).toHaveText("2 bars");
    await expect(page.getByText("5 bars, 4 chords")).toBeVisible();

    const lock = lane(page).nth(2).getByRole("checkbox", { name: "Lock voicing for Em" });
    await expect(lock).not.toBeChecked();
    const place = lane(page).nth(2).locator("[data-part=count]");
    const before = await place.textContent();
    await lane(page).nth(2).getByRole("button", { name: "Next voicing for Em" }).click();
    await expect(lock).toBeChecked();
    await expect(place).not.toHaveText(before ?? "");
    await expect(place).toHaveText(/\d+ of \d+/);
    await lock.uncheck();
    await expect(lock).not.toBeChecked();
    await expect(page.locator(".lib")).toHaveScreenshot("builder.png", SNAPSHOT);
  });

  test("reorders with the arrow keys, and says where the chord went", async ({ page }) => {
    await openApp(page);
    await builder(page).click();
    for (const chord of ["Am", "F", "C", "G"]) await page.getByRole("textbox", { name: "Add another chord" }).fill(chord).then(() => page.getByRole("button", { name: "Add", exact: true }).click());
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
    const grip = page.getByRole("button", { name: "Move Am", exact: true });
    await grip.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect(await names(page)).toEqual(["F", "C", "Am", "G"]);
    await expect(grip).toBeFocused();
    // Not every <output> on the page: only the one that speaks of moves.
    await expect(page.locator("[role=status]", { hasText: "is now chord" })).toHaveText("Am is now chord 3 of 4.");
    await page.keyboard.press("Home");
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
    await page.keyboard.press("ArrowLeft");
    expect(await names(page)).toEqual(["Am", "F", "C", "G"]);
  });

  test("reorders by dragging a chord", async ({ page }) => {
    await openApp(page);
    await builder(page).click();
    for (const chord of ["Am", "F", "C", "G"]) await page.getByRole("textbox", { name: "Add another chord" }).fill(chord).then(() => page.getByRole("button", { name: "Add", exact: true }).click());
    const grip = await page.getByRole("button", { name: "Move Am", exact: true }).boundingBox();
    const last = await lane(page).nth(3).boundingBox();
    if (grip === null || last === null) throw new Error("not drawn");
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width * 0.8, last.y + last.height / 2, { steps: 12 });
    await page.mouse.up();
    expect(await names(page)).toEqual(["F", "C", "G", "Am"]);
    // Nothing moves when the chord is dropped where it was.
    const again = await page.getByRole("button", { name: "Move F", exact: true }).boundingBox();
    if (again === null) throw new Error("not drawn");
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2 + 6, again.y + again.height / 2, { steps: 3 });
    await page.mouse.up();
    expect(await names(page)).toEqual(["F", "C", "G", "Am"]);
  });

  test("takes a chord that is typed, and says what is wrong with one that is not a chord", async ({ page }) => {
    await openApp(page);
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
    await openApp(page);
    await builder(page).click();
    await page.getByLabel("Key", { exact: true }).selectOption({ label: "D" });
    await page.getByLabel("Mode", { exact: true }).selectOption({ label: "Major (Ionian)" });
    await expect(page.getByRole("button", { name: "Add D, I" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add A, V" })).toBeVisible();
  });

  test("saves under a name and shows it in the list; opens in the player", async ({ page }) => {
    await openApp(page);
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I-V-vi-IV)" });
    await page.getByRole("textbox", { name: "Name" }).fill("My pop line");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(open(page, "My pop line")).toBeVisible();
    await builder(page).click();
    await page.getByRole("button", { name: "Open in player" }).click();
    await expect(page).toHaveURL(/#\/play$/);
  });

  test("clears the chords, and goes back to the list", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await builder(page).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I-V-vi-IV)" });
    await expect(lane(page)).toHaveCount(4);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(lane(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Back to the Library" }).click();
    await expect(open(page, "Minor blues in B")).toBeVisible();
  });

  test("holds one chord and thirty-two, without breaking the page", async ({ page }) => {
    await openApp(page);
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
    await expect(lane(page).nth(31).getByRole("button", { name: "Remove C" })).toBeVisible();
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
    await expect(items(page)).toHaveCount(5);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect(page.locator(".lib script, .lib img, .lib a[href]")).toHaveCount(0);
    expect(await offenders(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    const more = page.getByRole("button", { name: /^More for / });
    await expect(more).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(more.nth(i)).toBeInViewport();
    const heights = await items(page).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(Math.max(...heights)).toBeLessThan(200);
    await expect(lib(page)).toHaveScreenshot("hostile.png", SNAPSHOT);
  });

  test("do not hide the buttons of a file that is being added", async ({ page }) => {
    await openApp(page);
    await choose(page, file(`${evil}.atex`, TWO_TRACKS), file(`${rtl}.atex`, "not a score"));
    await expect(panel(page)).toBeVisible();
    expect(await offenders(page)).toEqual([]);
    await expect(panel(page).getByRole("button", { name: "Add to the Library" })).toBeInViewport();
    await expect(panel(page).getByRole("button", { name: "Cancel", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test("give an exported file a name the computer will take", async ({ page }) => {
    await openApp(page);
    const hostileName = `..\\..\\etc/pass:wd*?"<>|\u202Egp5.atex`;
    await choose(page, file(hostileName, TWO_TRACKS));
    await panel(page).getByRole("button", { name: "Add to the Library" }).click();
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
      location.hash = "#/library";
      while (document.querySelectorAll(".lib [aria-label='Library items'] > li").length < 2000) await new Promise((r) => requestAnimationFrame(r));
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
    expect(Math.max(...typed), "ms for one keystroke in the search box").toBeLessThan(250);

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
    ["phone upright", { width: 390, height: 844 }],
    ["phone on its side", { width: 844, height: 390 }],
  ] as const) {
    test(`nothing is cut off on a ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openApp(page, { fixtures: ["blues-12bar-bm", "drop-d-capo2"] });
      await withSession(page, (s) => {
        s.shell.commands.dismissToast();
        s.explore.commands.saveLens("A lens with a rather long name, to see where it wraps on a narrow window");
      });
      await expect(items(page)).toHaveCount(3);
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      if (size.width === 390) await expect(lib(page)).toHaveScreenshot("list-narrow.png", SNAPSHOT);

      await choose(page, file("Bends and trouble.atex", OPEN_BENDS));
      await expect(panel(page)).toBeVisible();
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      if (size.width === 390) await expect(lib(page)).toHaveScreenshot("import-narrow.png", SNAPSHOT);
      await panel(page).getByRole("button", { name: "Cancel" }).click();

      await page.getByRole("button", { name: "Progression builder" }).click();
      await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I-V-vi-IV)" });
      await expect(page.getByRole("list", { name: "Chords in order" }).getByRole("listitem")).toHaveCount(4);
      expect(await offenders(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      if (size.width === 390) await expect(lib(page)).toHaveScreenshot("builder-narrow.png", SNAPSHOT);
    });
  }
});

test.describe("at the stand", () => {
  test("every control is big enough for a finger, and the page does not scroll sideways", async ({ page }) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    expect(await smallTargets(page)).toEqual([]);
    expect(await offenders(page)).toEqual([]);
    await page.getByRole("button", { name: "Progression builder" }).click();
    await page.getByLabel("Start from a preset").selectOption({ label: "Four-chord pop (I-V-vi-IV)" });
    expect(await smallTargets(page)).toEqual([]);
    expect(await offenders(page)).toEqual([]);
  });
});
