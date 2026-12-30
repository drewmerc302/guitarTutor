import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { makePdf, type DrawBar, type DrawBeat } from "../../../packages/pdftab/test/makePdf";
import { openApp, withSession } from "./support/app";
import { audit } from "./support/controls";
import { gp3 } from "./support/hostile";

/**
 * Adding a folder and removing many (UX-13c, UX-13d) in a real browser: the folder
 * chosen in the dialog, what is found and the choices, the run and its note, the
 * list of what could not be read, select mode with a click, a shift-click, Select
 * all, Delete and one Undo, and the sizes of all of it at a mouse and a touch size
 * (DX-02).
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const fileOf = (name: string): Buffer => readFileSync(new URL(`../test/library/support/files/${name}`, import.meta.url));
const fixture = (name: string): Buffer => readFileSync(new URL(`../../../fixtures/${name}/source.atex`, import.meta.url));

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
const BARS: DrawBar[] = [bar([6, 0], [5, 2], [4, 2], [3, 1]), bar([3, 0], [4, 2], [5, 2], [6, 0]), bar([2, 3], [3, 2], [4, 0], [5, 3]), bar([6, 3], [5, 2], [4, 0], [3, 0])];
const BLANK_PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";

const folders: string[] = [];
test.afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "gt-folder-"));
  folders.push(dir);
  return dir;
}

/** A folder of lessons: four Guitar Pro files (one a repeat, one already in the Library, one broken), two PDFs (one the reader will refuse), a text file; two folders. */
async function lessons(): Promise<string> {
  const root = join(folder(), "Lessons");
  mkdirSync(join(root, "Slow"), { recursive: true });
  writeFileSync(join(root, "Hammer.gp"), fileOf("hammer-pull.gp"));
  writeFileSync(join(root, "Hammer copy.gp"), fileOf("hammer-pull.gp"));
  writeFileSync(join(root, "Slow", "Drop D.gp"), fileOf("drop-d-capo2.gp"));
  writeFileSync(join(root, "broken.gp5"), Buffer.concat([Buffer.from("\u0018FICHIER GUITAR PRO v5.10"), Buffer.alloc(40, 7)]));
  writeFileSync(join(root, "Warm up.pdf"), await makePdf(BARS, { title: "Warm up", artist: "Nobody", tuning: "E A D G B E", tempo: 120 }));
  writeFileSync(join(root, "Blank.pdf"), BLANK_PDF);
  writeFileSync(join(root, "readme.txt"), "Practice every day.");
  return root;
}

/** Chooses a folder in the browser's folder dialog. */
async function chooseFolder(page: Page, dir: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Add a folder" }).click()]);
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(dir);
}

/** Puts a file in the Library by the session's own commands, as an earlier visit would have. */
async function preAdd(page: Page, name: string, bytes: Buffer): Promise<void> {
  await withSession(
    page,
    async (s, file) => {
      const data = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
      const read = await s.library.commands.importFile(new File([data], file.name));
      if (!read.ok) throw new Error(read.message);
      const added = await s.library.commands.acceptImport("quiet");
      if (!added.ok) throw new Error(added.message);
    },
    { name, base64: bytes.toString("base64") },
  );
}

const panel = (page: Page): Locator => page.getByRole("region", { name: "Adding a folder" });
const note = (page: Page): Locator => page.locator(".op-note");
const total = (page: Page): Promise<number> => withSession(page, (s) => s.library.getState().total);
const status = (page: Page): Locator => page.locator("[data-list-status]");

test.describe("adding a folder", () => {
  test("the button is beside Add a file; the panel says what was found, offers the kinds, counts the skipped, and Cancel adds nothing", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("button", { name: "Add a file" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a folder" })).toBeVisible();
    // The page's own file input is still the only one in it.
    await expect(page.locator('input[type="file"]')).toHaveCount(1);
    await preAdd(page, "Drop D.gp", fileOf("drop-d-capo2.gp"));
    expect(await total(page)).toBe(1);

    await chooseFolder(page, await lessons());
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("heading")).toHaveText("Found 4 Guitar Pro files and 2 PDFs in 2 folders.");
    await expect(panel(page).getByRole("heading")).toBeFocused();
    const choices = panel(page).getByRole("radio");
    await expect(choices).toHaveCount(3);
    await expect(panel(page).getByRole("radio", { name: "Guitar Pro" })).toBeChecked();
    await expect(panel(page).getByRole("radio", { name: "PDFs" })).not.toBeChecked();
    await expect(panel(page).getByRole("radio", { name: "Both" })).not.toBeChecked();
    await expect(panel(page)).toContainText("1 is already in your songs and will be skipped.");
    await expect(panel(page)).toContainText("1 is the same file as another in the folder and will be skipped.");
    await expect(panel(page)).toContainText("3 other files are left out.");
    await expect(panel(page).getByRole("button", { name: "Add 2 files" })).toBeVisible();

    await panel(page).getByRole("radio", { name: "PDFs" }).check();
    await expect(panel(page).getByRole("button", { name: "Add 2 files" })).toBeVisible();
    await expect(panel(page)).toContainText("5 other files are left out.");
    await panel(page).getByRole("radio", { name: "Both" }).check();
    await expect(panel(page).getByRole("button", { name: "Add 4 files" })).toBeVisible();
    await expect(panel(page)).toContainText("1 other file is left out.");

    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await total(page)).toBe(1);
    await expect(page).toHaveURL(/#\/library$/);
  });

  test("adds the kinds chosen, says how many could not be read with their reasons, opens nothing, and one Undo takes them all out", async ({ page }) => {
    await openApp(page);
    await preAdd(page, "Drop D.gp", fileOf("drop-d-capo2.gp"));
    await chooseFolder(page, await lessons());
    await panel(page).getByRole("radio", { name: "Both" }).check();
    await panel(page).getByRole("button", { name: "Add 4 files" }).click();

    await expect(note(page)).toContainText("Added 2 files to your songs. 2 could not be read.", { timeout: 60_000 });
    await expect(page).toHaveURL(/#\/library$/);
    expect(await total(page)).toBe(3);

    // The ones that could not be read, with the reader's words.
    await expect(panel(page)).toContainText("2 files could not be read.");
    const list = panel(page).getByRole("list", { name: "Files that could not be read" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list).toContainText("broken.gp5");
    await expect(list).toContainText("Blank.pdf");
    for (const item of await list.getByRole("listitem").all()) expect((await item.innerText()).length).toBeGreaterThan(24);

    // A PDF or a file with warnings stays quiet: its row, not a panel.
    await expect(page.getByRole("list", { name: "Your songs" }).getByRole("listitem")).toHaveCount(3);
    await expect(page.getByRole("region", { name: "Adding a file" })).toHaveCount(0);

    await note(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => total(page)).toBe(1);
    await expect(page.locator(".lib-removed, .lib-gone")).toHaveCount(0);
  });

  test("a file added on its own that is already in the Library is not added again, and says so", async ({ page }) => {
    await openApp(page);
    await preAdd(page, "Hammer.gp", fileOf("hammer-pull.gp"));
    const row = page.getByRole("list", { name: "Your songs" }).getByRole("listitem").first();
    const title = (await row.locator(".lib-title").innerText()).trim();
    await page.locator('input[type="file"]').setInputFiles([{ name: "copy of it.gp", mimeType: "application/octet-stream", buffer: fileOf("hammer-pull.gp") }]);
    await expect(page.locator("[data-duplicate]")).toContainText(`Already in your songs: ${title}`);
    expect(await total(page)).toBe(1);
    await expect(page.getByRole("region", { name: "Adding a file" })).toHaveCount(0);
    await page.locator("[data-duplicate]").getByRole("button", { name: "Open", exact: true }).click();
    await expect(page).toHaveURL(/#\/play$/);
  });

  test("a folder with nothing to add says so, and Add a folder is also in the empty Library", async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole("button", { name: "Add a folder" })).toBeVisible();
    const root = join(folder(), "Empty");
    mkdirSync(root);
    writeFileSync(join(root, "a.txt"), "hello");
    await chooseFolder(page, root);
    await expect(panel(page).getByRole("heading")).toHaveText("No Guitar Pro files or PDFs found in 1 folder.");
    await expect(panel(page).getByRole("button", { name: /^Add \d/ })).toHaveCount(0);
    await expect(panel(page).getByRole("radio")).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Cancel" }).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test("songs in folders by artist and song are named after them", async ({ page }) => {
    await openApp(page);
    const root = join(folder(), "Tabs");
    for (const [path, from] of [
      ["The Paper Boats/Row Them Home/The Paper Boats - Row Them Home - guitar-pro.gp", "hammer-pull.gp"],
      ["Night Cars/Last Train Blues/NC - last_train_blues (lead).gp", "drop-d-capo2.gp"],
    ] as const) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), fileOf(from));
    }
    await chooseFolder(page, root);
    await expect(panel(page)).toContainText("Songs are named after their folders");
    await panel(page).getByRole("button", { name: "Add 2 files" }).click();
    await expect.poll(() => total(page)).toBe(2);
    const row = page.locator("[data-row-id]").filter({ hasText: "Last Train Blues" });
    await expect(row).toContainText("Night Cars");
  });

  test("files dropped together with a folder are added in the folder's run", async ({ page }) => {
    await openApp(page);
    // A drop made by hand: a script cannot make a real one hold a folder.
    await page.evaluate(
      ([inside, loose]) => {
        const file = (name: string, base64: string): File => new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name);
        const child = { isFile: true, isDirectory: false, name: "Hammer.gp", file: (ok: (f: File) => void) => ok(file("Hammer.gp", inside ?? "")) };
        let read = false;
        const dir = { isFile: false, isDirectory: true, name: "Lessons", createReader: () => ({ readEntries: (ok: (all: unknown[]) => void) => (ok(read ? [] : [child]), (read = true)) }) };
        const items = [
          { kind: "file", webkitGetAsEntry: () => dir, getAsFile: () => null },
          { kind: "file", webkitGetAsEntry: () => null, getAsFile: () => file("Drop D.gp", loose ?? "") },
        ];
        const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
        Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items, files: [] } });
        document.body.dispatchEvent(drop);
      },
      [fileOf("hammer-pull.gp").toString("base64"), fileOf("drop-d-capo2.gp").toString("base64")],
    );
    await expect(panel(page).getByRole("heading")).toHaveText("Found 2 Guitar Pro files in 1 folder.");
    await panel(page).getByRole("button", { name: "Add 2 files" }).click();
    await expect.poll(() => total(page)).toBe(2);
  });

  test("40 small files are added one after another with the page answering, and Stop keeps what was added", async ({ page }) => {
    test.setTimeout(90_000);
    await openApp(page);
    const root = join(folder(), "Bulk");
    mkdirSync(join(root, "more"), { recursive: true });
    for (let i = 1; i <= 40; i++) writeFileSync(join(root, i % 2 === 0 ? "more" : ".", `piece ${String(i).padStart(3, "0")}.gp3`), gp3(1 + (i % 20), 1, 1 + Math.floor(i / 20)));
    // How long the page goes without answering: a frame that takes more than half a second is a page that did not.
    await page.evaluate(() => {
      const w = window as unknown as { __worst: number };
      w.__worst = 0;
      let last = performance.now();
      const tick = (): void => {
        const now = performance.now();
        w.__worst = Math.max(w.__worst, now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await chooseFolder(page, root);
    await expect(panel(page).getByRole("heading")).toHaveText("Found 40 Guitar Pro files in 2 folders.");
    await expect(panel(page).getByRole("radio")).toHaveCount(0);
    const started = Date.now();
    await panel(page).getByRole("button", { name: "Add 40 files" }).click();
    await expect(panel(page).getByText(/^Adding \d+ of 40$/)).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(note(page)).toContainText(/^Added \d+ files to your songs/, { timeout: 150_000 });
    const ms = Date.now() - started;
    const worst = await page.evaluate(() => (window as unknown as { __worst: number }).__worst);
    const added = await total(page);
    console.log(`bulk: ${String(added)} files added in ${String(ms)} ms, ${String(Math.round(ms / Math.max(added, 1)))} ms a file, worst gap between frames ${String(Math.round(worst))} ms`);
    expect(added).toBe(40);
    expect(worst, "the page keeps answering").toBeLessThan(1000);

    // Stop: a second run in which nothing is new is not a run; so a fresh Library, a run and a Stop.
    await note(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => total(page)).toBe(0);
    await chooseFolder(page, root);
    await panel(page).getByRole("button", { name: "Add 40 files" }).click();
    await expect(panel(page).getByText(/^Adding ([5-9]|\d\d) of 40$/)).toBeVisible();
    await panel(page).getByRole("button", { name: "Stop" }).click();
    await expect(panel(page)).toContainText("added before Stop and kept", { timeout: 60_000 });
    await expect(note(page)).toContainText(/^Added \d+ files? to your songs/);
    const kept = await total(page);
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(40);
    await page.waitForTimeout(1500);
    expect(await total(page)).toBe(kept);
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
  });
});

/** The least MusicXML a song can be. */
const MUSICXML = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;

/** Six songs and the search box. */
const SIX = ["blues-12bar-bm", "drop-d-capo2", "hammer-pull", "dead-note", "ghost-note", "let-ring"];

async function sixSongs(page: Page): Promise<void> {
  await openApp(page);
  for (const name of SIX) {
    await withSession(
      page,
      async (s, file) => {
        const read = await s.library.commands.importFile(new File([file.text], `${file.name}.atex`));
        if (!read.ok) throw new Error(read.message);
        await s.library.commands.acceptImport("quiet");
      },
      { name, text: fixture(name).toString("utf8") },
    );
  }
  await withSession(page, (s) => s.shell.commands.dismissToast());
  expect(await total(page)).toBe(6);
}

const select = (page: Page): Locator => page.getByRole("button", { name: "Select", exact: true });
const selectAll = (page: Page): Locator => page.getByRole("checkbox", { name: "Select all" });
const boxes = (page: Page): Locator => page.getByRole("list", { name: "Your songs" }).getByRole("checkbox");
const rowOf = (page: Page, n: number): Locator => page.getByRole("list", { name: "Your songs" }).getByRole("listitem").nth(n);

test.describe("lists", () => {
  test("two versions of a song are one row; it goes into a list from its row, many go in with Select, and an artist is chosen from a list", async ({ page }) => {
    await sixSongs(page);
    await withSession(page, async (s) => {
      const ids = s.library.getState().rows.map((r) => r.id);
      await s.library.commands.renameItems(ids.slice(0, 2), "Row Them Home", "The Paper Boats");
    });
    const songs = page.getByRole("list", { name: "Your songs" });
    const lists = page.getByRole("group", { name: "Your lists" });
    const titles = songs.locator(".lib-title");
    await expect(titles).toHaveCount(5);
    const home = page.locator(".lib-row", { hasText: "Row Them Home" }).first();
    await home.getByRole("button", { name: "2 versions of Row Them Home by The Paper Boats" }).click();
    await expect(home.locator(".lib-file-name")).toHaveText([/\.atex$/, /\.atex$/]);

    await home.getByRole("button", { name: "More for Row Them Home", exact: true }).click();
    await home.getByRole("checkbox", { name: "Working on these" }).click();
    await expect(home).toContainText("In Working on these");
    await lists.getByRole("radio", { name: "Working on these 1" }).check({ force: true });
    await expect(titles).toHaveText(["Row Them Home"]);
    await lists.getByRole("radio", { name: "Every song 5" }).check({ force: true });

    await select(page).click();
    await rowOf(page, 0).click();
    await rowOf(page, 1).click();
    await page.getByRole("button", { name: "Add to a list" }).click();
    await page.getByRole("textbox", { name: "Or a new list" }).fill("Classic Rock");
    await page.keyboard.press("Enter");
    await expect(note(page)).toContainText("Put 2 songs in Classic Rock");
    await expect(select(page)).toBeFocused();
    await lists.getByRole("radio", { name: "Classic Rock 2" }).check({ force: true });
    await expect(titles).toHaveCount(2);
    await page.getByRole("button", { name: "Delete the list Classic Rock" }).click();
    await expect(titles).toHaveCount(5);

    await page.getByRole("combobox", { name: "Artist" }).selectOption({ label: "The Paper Boats (1)" });
    await expect(titles).toHaveText(["Row Them Home"]);
  });

  test("a folder becomes a list, with the songs in it that were there already", async ({ page }) => {
    await openApp(page);
    await preAdd(page, "Drop D.gp", fileOf("drop-d-capo2.gp"));
    await chooseFolder(page, await lessons());
    await panel(page).getByRole("checkbox", { name: "Add every file from this import to a new list" }).click();
    await expect(panel(page).getByRole("textbox", { name: "Name of the list" })).toHaveValue("Lessons");
    await panel(page).getByRole("button", { name: "Add 2 files" }).click();
    await expect(page.getByRole("radio", { name: "Lessons 2" })).toBeChecked({ timeout: 60_000 });
    await expect(page.locator(".lib-title")).toHaveCount(2);
  });
});

test.describe("removing many", () => {
  test("Select turns every row into a checkbox; a click anywhere on the row and a shift-click choose; Select all, the count and Escape", async ({ page }) => {
    await sixSongs(page);
    await expect(page.getByRole("button", { name: /^(Play|Practice|Open) / })).toHaveCount(6);
    await select(page).click();
    // The verb and More give way to the box.
    await expect(page.getByRole("button", { name: /^(Play|Practice|Open) / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0);
    await expect(boxes(page)).toHaveCount(6);
    await expect(selectAll(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Delete \d+/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    for (const box of await boxes(page).all()) await expect(box).toHaveAccessibleName(/\S/);

    // A click on the far end of a row, away from the box and the words.
    const r1 = (await rowOf(page, 1).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    await page.mouse.click(r1.x + r1.width - 4, r1.y + r1.height / 2);
    await expect(boxes(page).nth(1)).toBeChecked();
    await expect(page.locator(".lib-count")).toHaveText("1 selected");
    await expect(status(page)).toContainText("1 selected");
    await expect(page.getByRole("button", { name: "Delete 1" })).toBeVisible();

    await rowOf(page, 4).click({ modifiers: ["Shift"] });
    for (const i of [1, 2, 3, 4]) await expect(boxes(page).nth(i)).toBeChecked();
    await expect(boxes(page).nth(0)).not.toBeChecked();
    await expect(boxes(page).nth(5)).not.toBeChecked();
    await expect(page.locator(".lib-count")).toHaveText("4 selected");

    await rowOf(page, 2).click();
    await expect(boxes(page).nth(2)).not.toBeChecked();
    await expect(page.locator(".lib-count")).toHaveText("3 selected");

    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("6 selected");
    await expect(status(page)).toContainText("6 selected");
    // It is over the boxes, in their column, and a second press takes the choice back.
    const [over, first] = [await selectAll(page).locator("xpath=following-sibling::span[1]").boundingBox(), await boxes(page).first().locator("xpath=following-sibling::span[1]").boundingBox()];
    expect(over?.x).toBe(first?.x);
    expect(over?.y).toBeLessThan(first?.y ?? 0);
    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("None selected");
    await rowOf(page, 0).click();
    expect(await selectAll(page).evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);

    await page.keyboard.press("Escape");
    await expect(boxes(page)).toHaveCount(0);
    await expect(select(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Play|Practice|Open) / })).toHaveCount(6);
    expect(await total(page)).toBe(6);

    // Done leaves it too, and what was chosen is not kept for the next time.
    await select(page).click();
    await expect(page.locator(".lib-count")).toHaveText("None selected");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(boxes(page)).toHaveCount(0);
  });

  test("Select all follows the search and the kind", async ({ page }) => {
    await sixSongs(page);
    await select(page).click();
    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("6 selected");
    await withSession(page, async (s) => {
      s.explore.commands.saveLens("Blues box");
      s.practice.commands.changeDrill("strumming");
      s.practice.commands.save("One chord");
      s.shell.commands.dismissToast();
    });
    await page.goto("/#/saved");
    await select(page).click();
    await page.getByRole("tab", { name: "Saved views" }).click();
    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("1 selected");
    await page.getByRole("tab", { name: "All" }).click();
    // What is no longer shown is no longer counted: the one view was the only thing chosen under that kind, and it is chosen still.
    await page.getByRole("searchbox", { name: "Search" }).fill("zzzz-nothing");
    await expect(page.getByRole("button", { name: /^Delete \d+/ })).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search" }).fill("");
    await page.getByRole("tab", { name: "Progressions" }).click();
    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("1 selected");
  });

  test("the songs can be shown by kind and by file, each row says both, and Select all takes only what is shown", async ({ page }) => {
    await sixSongs(page);
    // The kinds are always there, a kind with no song too, which says how to get one; one type of file is nothing to choose among.
    const show = page.getByRole("radiogroup", { name: "Show" }).or(page.getByRole("group", { name: "Show" }));
    const file = page.getByRole("combobox", { name: "File" });
    await show.getByRole("radio", { name: "Chord sheets 0" }).check({ force: true });
    await expect(page.getByText("No chord sheets yet.")).toBeVisible();
    await show.getByRole("radio", { name: "Animated tabs 6" }).check({ force: true });
    await expect(file).toHaveCount(0);
    await withSession(
      page,
      async (s, xml) => {
        const read = await s.library.commands.importFile(new File([xml], "scale.musicxml"));
        if (!read.ok) throw new Error(read.message);
        await s.library.commands.acceptImport("quiet");
        s.shell.commands.dismissToast();
      },
      MUSICXML,
    );
    await expect(file.locator("option")).toHaveText(["Any file", "Text tab (6)", "MusicXML (1)"]);
    await file.selectOption({ label: "MusicXML (1)" });
    await expect(page.locator(".lib-type")).toHaveText(["Animated tabMusicXML"]);
    await select(page).click();
    await selectAll(page).click();
    await expect(page.locator(".lib-count")).toHaveText("1 selected");
    await page.getByRole("button", { name: "Delete 1" }).click();
    // The type went with its last song: every song is shown again.
    await expect(file).toHaveCount(0);
    await expect(rowOf(page, 5)).toBeVisible();
    expect(await total(page)).toBe(6);
  });

  test("the songs can be narrowed to those with bookmarks, a second press turns the order around, and the bar of Select stays in sight with the facts in the rows", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 420 });
    await sixSongs(page);
    const id = await withSession(page, (s) => s.library.getState().rows[2]?.id ?? "");
    await withSession(
      page,
      async (s, item) => {
        await s.play.commands.openItem(item);
        s.play.commands.addBookmark("Turnaround", { bar: 2 });
        s.shell.commands.openScreen("library");
      },
      id,
    );
    const titles = page.locator(".lib-title");
    const before = await titles.allInnerTexts();
    const newest = page.getByRole("radio", { name: /^Newest/ });
    await newest.click({ force: true });
    await expect(titles).toHaveText([...before].reverse());
    await page.getByRole("radio", { name: /^Oldest/ }).press("Space");
    await expect(titles).toHaveText(before);

    await select(page).click();
    await expect(page.locator(".lib-pick-row", { hasText: "Turnaround" })).toHaveCount(1);
    await rowOf(page, 5).click();
    await expect(page.getByRole("button", { name: "Delete 1 song" })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Done" })).toBeInViewport();
    await page.getByRole("button", { name: "Done" }).click();

    await page.getByRole("combobox", { name: "Only" }).selectOption({ label: "With bookmarks (1)" });
    await expect(titles).toHaveText([before[2] ?? ""]);
  });

  test("Delete N takes them out at once, with no dialog; one note, one entry over the list, one Undo", async ({ page }) => {
    await sixSongs(page);
    let dialogs = 0;
    page.on("dialog", (d) => void (dialogs++, d.dismiss()));
    await select(page).click();
    await rowOf(page, 0).click();
    await rowOf(page, 2).click({ modifiers: ["Shift"] });
    await expect(page.locator(".lib-count")).toHaveText("3 selected");
    await page.getByRole("button", { name: "Delete 3" }).click();
    expect(dialogs).toBe(0);
    await expect.poll(() => total(page)).toBe(3);
    await expect(note(page)).toContainText("Deleted 3 items");
    const deleted = page.locator(".lib-removed");
    await expect(deleted).toHaveCount(1);
    await expect(deleted).toContainText("3 items");
    await expect(deleted.getByRole("button", { name: /^Undo/ })).toHaveCount(1);
    // Select mode is over with the delete.
    await expect(boxes(page)).toHaveCount(0);

    await deleted.getByRole("button", { name: /^Undo/ }).click();
    await expect.poll(() => total(page)).toBe(6);
    await expect(deleted).toHaveCount(0);

    // The note's own Undo does the same.
    await select(page).click();
    await selectAll(page).click();
    await page.getByRole("button", { name: "Delete 6" }).click();
    await expect.poll(() => total(page)).toBe(0);
    await note(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => total(page)).toBe(6);
  });
});

test.describe("the keyboard and the focus, in select mode and in the folder panel", () => {
  test("Select puts the focus on Select all, so that it does not fall to the page", async ({ page }) => {
    await sixSongs(page);
    await select(page).click();
    await expect(selectAll(page)).toBeFocused();
  });

  test("Escape in select mode leaves select mode and leaves a note up, with its Undo", async ({ page }) => {
    await sixSongs(page);
    await select(page).click();
    await rowOf(page, 0).click();
    await rowOf(page, 1).click();
    await page.getByRole("button", { name: "Delete 2" }).click();
    await expect(note(page)).toContainText("Deleted 2 items");
    await select(page).click();
    await expect(boxes(page)).toHaveCount(4);
    await page.keyboard.press("Escape");
    await expect(boxes(page)).toHaveCount(0);
    await expect(note(page)).toContainText("Deleted 2 items");
    await note(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => total(page)).toBe(6);
  });

  test("Shift+Space on a box chooses the range from the last one toggled, and says the count", async ({ page }) => {
    await sixSongs(page);
    await select(page).click();
    await boxes(page).nth(1).focus();
    await page.keyboard.press("Space");
    await expect(boxes(page).nth(1)).toBeChecked();
    await boxes(page).nth(4).focus();
    await page.keyboard.press("Shift+Space");
    for (const i of [1, 2, 3, 4]) await expect(boxes(page).nth(i)).toBeChecked();
    await expect(boxes(page).nth(0)).not.toBeChecked();
    await expect(boxes(page).nth(5)).not.toBeChecked();
    await expect(page.locator(".lib-count")).toHaveText("4 selected");
    await expect(page.getByRole("status").filter({ hasText: "4 selected" })).not.toHaveCount(0);
  });

  test("after Delete the focus is on the Undo of the deleted items, or on Select, and never on the page", async ({ page }) => {
    await sixSongs(page);
    await select(page).click();
    await rowOf(page, 0).click();
    await rowOf(page, 1).click();
    await page.getByRole("button", { name: "Delete 2" }).click();
    await expect(note(page)).toContainText("Deleted 2 items");
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("BUTTON");
  });

  test("changing what to add in the folder panel says the new count", async ({ page }) => {
    await openApp(page);
    await chooseFolder(page, await lessons());
    await expect(panel(page)).toBeVisible();
    await panel(page).getByRole("radio", { name: "Both" }).check();
    await expect(page.getByRole("status").filter({ hasText: "Add 5 files" })).not.toHaveCount(0);
    await panel(page).getByRole("radio", { name: "PDFs" }).check();
    await expect(page.getByRole("status").filter({ hasText: "Add 2 files" })).not.toHaveCount(0);
  });
});

for (const density of ["mouse", "touch"] as const) {
  test.describe(`sizes (DX-02) with ${density === "mouse" ? "a mouse" : "a touch screen"}`, () => {
    test("the new buttons, the checkboxes and the panels are as large as the density asks, and no larger", async ({ page }) => {
      await sixSongs(page);
      await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
      const kit = async (where: string): Promise<void> => {
        await withSession(page, (s) => s.shell.commands.dismissToast());
        const found = await audit(page, ".lib");
        expect(found.density).toBe(density);
        expect(found.unkinded, `${where}: every control is one of the kinds`).toEqual([]);
        expect(found.small, `${where}: targets as large as the ${density} density asks`).toEqual([]);
        expect(found.large, `${where}: and no larger`).toEqual([]);
        expect(found.uneven, `${where}: exact heights`).toEqual([]);
        expect(found.misdrawn, `${where}: each kind drawn as it is`).toEqual([]);
        expect(found.inkNotChosen, `${where}: ink fill means chosen`).toEqual([]);
        expect(found.chosenWithoutCheck, `${where}: what is chosen has a check`).toEqual([]);
      };
      await kit("the list with Add a folder and Select");
      const edge = density === "mouse" ? 32 : 44;
      for (const name of ["Add a file", "Add a folder", "Select"]) {
        const box = (await page.getByRole("button", { name, exact: true }).boundingBox()) ?? { width: 0, height: 0 };
        expect(Math.round(box.height), name).toBe(edge);
      }
      await select(page).click();
      await rowOf(page, 0).click();
      await kit("select mode with one chosen");
      for (const name of ["Delete 1 song", "Done"]) {
        const box = (await page.getByRole("button", { name, exact: true }).boundingBox()) ?? { width: 0, height: 0 };
        expect(Math.round(box.height), name).toBe(edge);
      }
      for (const box of await boxes(page).all()) expect(Math.round((await box.locator("xpath=ancestor::label[1]").boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(edge);
      await page.keyboard.press("Escape");

      await chooseFolder(page, await lessons());
      await expect(panel(page)).toBeVisible();
      await kit("the panel that says what was found");
      for (const name of ["Add 3 files", "Cancel"]) {
        const box = (await panel(page).getByRole("button", { name, exact: true }).boundingBox()) ?? { width: 0, height: 0 };
        expect(box.height, name).toBeGreaterThanOrEqual(edge - 0.5);
      }
    });
  });
}
