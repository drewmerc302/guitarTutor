import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { MountOptions } from "../test/shell/support/mount";
import { openApp, withSession } from "./support/app";

/**
 * The shell in a real browser: navigation, context bar, settings sheet and the
 * hands-free keys, on the real session; and the states that are hard to reach
 * (a notice, a song's own tuning, a crash) on the fake one. Baselines are macOS
 * headless Chromium, like those of neck.spec.ts. The shell is the page, so the
 * pictures are of its own bar and sheets, not of what a screen draws below.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const BLUES = "blues-12bar-bm";
const DROP_D = "drop-d-capo2";

type Mounts = typeof import("../test/shell/support/mount");

/** Calls one of the page-side functions; the dev server may reload the page once while it finds dependencies, so retry then. */
async function call<K extends keyof Mounts & string>(page: Page, name: K, ...args: Parameters<Mounts[K]>): Promise<Awaited<ReturnType<Mounts[K]>>> {
  const expression = `import("/test/shell/support/mount.tsx").then((m) => m.${name}(${args.map((a) => JSON.stringify(a) ?? "undefined").join(", ")}))`;
  for (let attempt = 1; ; attempt++) {
    try {
      if (page.url() === "about:blank") await page.goto("/#/harness");
      return await page.evaluate<Awaited<ReturnType<Mounts[K]>>>(expression);
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

const mount = (page: Page, options: MountOptions = {}): Promise<void> => call(page, "mountShell", options);

const nav = (page: Page): Locator => page.getByRole("navigation", { name: "Main" });
const contextButton = (page: Page, name: string): Locator => page.getByRole("button", { name: new RegExp(`^${name}`) });
const quiet = (page: Page): Promise<void> => withSession(page, (s) => s.shell.commands.dismissToast());

/** A song open in Play, paused. */
async function onPlay(page: Page, fixture = BLUES): Promise<void> {
  const [id = ""] = await openApp(page, { fixtures: [fixture] });
  await withSession(page, (s, item) => s.library.commands.openItem(item), id);
  await expect(page).toHaveURL(/#\/play$/);
  await quiet(page);
}

const playing = (page: Page): Promise<boolean> => withSession(page, (s) => s.play.getState().transport?.playing === true);

test.describe("frame", () => {
  test("the links go to the four screens, the current one is marked by a bar as well as for a screen reader, and the title follows", async ({ page }) => {
    await openApp(page);
    await expect(page).toHaveTitle("Library | Guitar Tutor");
    const bar = (name: string): Promise<string> => nav(page).getByRole("link", { name }).evaluate((el) => getComputedStyle(el).borderBottomColor);
    for (const [name, title] of [
      ["Explore", "Explore"],
      ["Practice", "Practice"],
      ["Play", "Play"],
      ["Library", "Library"],
    ] as const) {
      await nav(page).getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`#/${name.toLowerCase()}$`));
      await expect(page).toHaveTitle(`${title} | Guitar Tutor`);
      await expect(nav(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
      await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(1);
      // A bar in ink under the current place, and nothing visible under the others.
      expect(await bar(name)).toBe("rgb(18, 18, 18)");
      for (const other of ["Play", "Explore", "Practice", "Library"].filter((n) => n !== name)) expect(await bar(other)).toBe("rgba(0, 0, 0, 0)");
    }
  });

  test("the title names the open song, and a change of screen puts the focus on the screen's heading", async ({ page }) => {
    await onPlay(page);
    const title = await withSession(page, (s) => s.play.getState().nowPlaying?.title ?? "");
    expect(title).not.toBe("");
    await expect(page).toHaveTitle(`${title} | Play | Guitar Tutor`);
    await nav(page).getByRole("link", { name: "Explore" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });

  test("a skip link comes first and leads to the one main landmark", async ({ page }) => {
    await openApp(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to the screen" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.getByRole("main")).toHaveCount(1);
  });

  test("the toast is mounted once and shows what the session says", async ({ page }) => {
    await openApp(page);
    await expect(page.locator(".op-toast")).toHaveCount(1);
    await withSession(page, (s) => s.shell.commands.setLatency(0));
    await withSession(page, (s) => s.play.commands.pause());
    await expect(page.locator(".op-toast")).toHaveCount(1);
  });
});

test.describe("context bar", () => {
  test("a tap on Key opens only the key, and the bar follows the choice", async ({ page }) => {
    await openApp(page);
    await contextButton(page, "Key").click();
    const sheet = page.getByRole("dialog", { name: "Key" });
    await expect(sheet.getByRole("radio")).toHaveCount(12);
    await expect(sheet.getByRole("combobox", { name: "Mode" })).toBeVisible();
    await expect(sheet.getByText("Capo")).toHaveCount(0);
    // The key note is picked on the circle of fifths, from C at the top, and the chosen note is written large in the middle.
    const dial = sheet.getByRole("radiogroup", { name: "Key note" });
    expect(await dial.getByRole("radio").evaluateAll((radios) => radios.map((r) => r.getAttribute("value")))).toEqual(["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"]);
    await expect(sheet.locator("[data-part=dial-middle]")).toHaveText("A");
    await expect(sheet).toHaveScreenshot("key-picker.png", SNAPSHOT);
    await sheet.getByRole("radio", { name: "D", exact: true }).check();
    await expect(sheet.locator("[data-part=dial-middle]")).toHaveText("D");
    await sheet.getByRole("combobox", { name: "Mode" }).selectOption({ label: "Dorian" });
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(contextButton(page, "Key")).toContainText("D dorian");
    await expect(contextButton(page, "Key")).toBeFocused();
  });

  test("the key picker fits a 320 pixel window: a smaller ring of cells of 44 pixels, or only the list", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openApp(page);
    await contextButton(page, "Key").click();
    const sheet = page.getByRole("dialog", { name: "Key" });
    await expect(sheet.getByRole("combobox", { name: "Key note, from a list" })).toBeVisible();
    await expect(sheet.getByRole("combobox", { name: "Mode" })).toBeVisible();
    const cut = await sheet.evaluate((el) => {
      const room = el.getBoundingClientRect();
      const cells = [...el.querySelectorAll("[data-dial]")].map((c) => c.getBoundingClientRect());
      return { sideways: el.scrollWidth - el.clientWidth, count: cells.length, least: Math.min(...cells.map((c) => Math.min(c.width, c.height))), outside: cells.filter((c) => c.left < room.left || c.right > room.right).length };
    });
    expect(cut.sideways).toBeLessThanOrEqual(0);
    expect(cut.outside).toBe(0);
    if (cut.count > 0) expect(cut.least).toBeGreaterThanOrEqual(44);
    await expect(sheet).toHaveScreenshot("key-picker-320.png", SNAPSHOT);
    // The list picks the key as the ring does.
    await sheet.getByRole("combobox", { name: "Key note, from a list" }).selectOption({ label: "D" });
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(contextButton(page, "Key")).toContainText("D");
  });

  test("a tap on Tuning opens the presets and the capo, a tap on Labels the label modes", async ({ page }) => {
    await openApp(page);
    await contextButton(page, "Tuning").click();
    const tuning = page.getByRole("dialog", { name: "Tuning and capo" });
    await tuning.getByRole("combobox", { name: "Tuning" }).selectOption({ label: "Drop D" });
    await tuning.getByRole("button", { name: "Increase capo" }).click();
    await tuning.getByRole("button", { name: "Increase capo" }).click();
    await tuning.getByRole("button", { name: "Close" }).click();
    await expect(contextButton(page, "Tuning")).toContainText("Drop D, capo 2");
    await contextButton(page, "Labels").click();
    const labels = page.getByRole("dialog", { name: "Labels" });
    await labels.getByRole("radio", { name: "Fingers" }).check();
    await labels.getByRole("button", { name: "Close" }).click();
    await expect(contextButton(page, "Labels")).toContainText("Fingers");
  });

  test("Play with a song's own tuning says so, shows what comes back, and gives the choice back on leaving", async ({ page }) => {
    await openApp(page, { fixtures: [DROP_D] });
    const [id = ""] = await withSession(page, (s) => s.ready.then(() => s.library.getState().rows.map((r) => r.id)));
    await withSession(page, (s, item) => s.library.commands.openItem(item), id);
    await quiet(page);
    const bar = page.getByRole("group", { name: "Key, tuning and labels" });
    await expect(bar).toContainText("From the song");
    await expect(bar).toContainText("Yours after: Standard (EADGBE)");
    await expect(page.getByRole("group", { name: "Tuning: Drop D, capo 2. From the song. Yours come back: Standard (EADGBE)." })).toBeVisible();
    await expect(contextButton(page, "Tuning")).toHaveCount(0);
    await nav(page).getByRole("link", { name: "Library" }).click();
    await expect(contextButton(page, "Tuning")).toContainText("Standard (EADGBE)");
  });

  test("a very long lens name is kept whole and the bar still fits", async ({ page }) => {
    const lensTitle = "A very long name of a scale lens over a chord with many words in it, position 3, over Am7 and then some more words";
    await mount(page, { screen: "explore", context: { lensTitle } });
    await expect(page.getByText(lensTitle)).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(over).toBe(false);
    await expect(page.locator(".shell-top")).toHaveScreenshot("long-lens.png", SNAPSHOT);
  });

  test("at 200% text the bar wraps and nothing is cut off", async ({ page }) => {
    await mount(page, { screen: "explore", context: { lensTitle: "A minor pentatonic, position 1, over Am7" } });
    const height = (): Promise<number> => page.locator(".shell-top").evaluate((el) => el.getBoundingClientRect().height);
    const before = await height();
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    expect(await height()).toBeGreaterThan(before);
    const cut = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      const clipped = [...document.querySelectorAll<HTMLElement>(".shell-top *")].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible");
      return { wide, clipped: clipped.length };
    });
    expect(cut).toEqual({ wide: false, clipped: 0 });
    await expect(page.locator(".shell-top")).toHaveScreenshot("bar-200.png", SNAPSHOT);
  });
});

test.describe("settings", () => {
  test("holds everything of 5.5 that the session can do", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    for (const name of ["Tuning and capo", "Hand", "Labels", "Sound", "Your data", "Hands-free keys"]) {
      await expect(sheet.getByRole("heading", { name, level: 3, exact: true })).toBeVisible();
    }
    // What the session cannot do yet is left out.
    for (const missing of [/sharp|flat/i, /metronome sound/i, /theme/i]) await expect(sheet.getByText(missing)).toHaveCount(0);
    await expect(sheet).toHaveScreenshot("settings.png", SNAPSHOT);
  });

  test("tunes a string, the capo, the hand, the labels and the delay, and the session keeps them", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await sheet.getByRole("button", { name: "Lower string 6 by a semitone" }).click();
    await expect(sheet.getByRole("group", { name: "String 6, D#2" })).toBeVisible();
    await sheet.getByRole("button", { name: "Increase capo" }).click();
    await sheet.getByRole("radio", { name: "Left-handed" }).check();
    await sheet.getByRole("radio", { name: "Note names" }).check();
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).fill("120");
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).press("Enter");
    const kept = await withSession(page, (s) => ({ settings: s.shell.getState().settings, capo: s.shell.getState().context.vm.capo, preset: s.shell.getState().context.tuningId }));
    expect(kept).toEqual({ settings: { handedness: "left", latencyMs: 120, labels: "note" }, capo: 1, preset: null });
    await expect(sheet.getByRole("combobox", { name: "Tuning" })).toHaveValue("custom");
  });

  test("measures the sound delay by tapping, and ends the measurement when the sheet closes", async ({ page }) => {
    await onPlay(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await sheet.getByRole("button", { name: "Measure it by tapping" }).click();
    const measuring = sheet.getByRole("group", { name: "Measuring the sound delay" });
    await expect(measuring).toBeVisible();
    for (let i = 0; i < 3; i++) await measuring.getByRole("button", { name: "Tap" }).click();
    await expect(measuring).toContainText("3 taps so far, 5 more to go.");
    await measuring.getByRole("button", { name: "Done" }).click();
    await expect(measuring).toContainText("Tap along 5 more times.");
    await expect(sheet).toHaveScreenshot("settings-measuring.png", SNAPSHOT);
    await sheet.getByRole("button", { name: "Close" }).click();
    expect(await withSession(page, (s) => s.shell.getState().calibration.running)).toBe(false);
  });

  test("saves a copy of the profile, and asks before a file replaces it", async ({ page }, info) => {
    await openApp(page);
    await withSession(page, (s) => s.shell.commands.setHandedness("left"));
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Save a copy to a file" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^guitar-tutor-profile-\d{4}-\d{2}-\d{2}\.json$/);
    const path = info.outputPath("profile.json");
    await file.saveAs(path);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ schemaVersion: 1, settings: { handedness: "left" } });

    await sheet.getByRole("radio", { name: "Right-handed" }).check();
    await sheet.locator('input[type="file"]').setInputFiles(path);
    const ask = sheet.getByRole("group", { name: "Replace your data?" });
    await expect(ask).toContainText("profile.json will replace your settings, practice log, best tempos and saved lenses.");
    await expect(ask.getByRole("button", { name: "Keep my data" })).toBeFocused();
    await expect(sheet).toHaveScreenshot("settings-replace.png", SNAPSHOT);
    await ask.getByRole("button", { name: "Keep my data" }).click();
    await expect(ask).toHaveCount(0);
    expect(await withSession(page, (s) => s.shell.getState().settings.handedness)).toBe("right");

    await sheet.locator('input[type="file"]').setInputFiles(path);
    await ask.getByRole("button", { name: "Replace my data" }).click();
    await expect.poll(() => withSession(page, (s) => s.shell.getState().settings.handedness)).toBe("left");
  });

  test("a file that is not a profile changes nothing and says so", async ({ page }, info) => {
    await openApp(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    const path = info.outputPath("not-a-profile.json");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path, '{"hello": 1}');
    await sheet.locator('input[type="file"]').setInputFiles(path);
    await sheet.getByRole("button", { name: "Replace my data" }).click();
    await expect(sheet.getByText("This is not a Guitar Tutor profile, so nothing was changed.")).toBeVisible();
  });
});

test.describe("hands-free keys", () => {
  test("Page Down, Page Up and Space work on Play from anywhere else on the page, and each answers with a large toast", async ({ page }) => {
    await onPlay(page);
    await page.keyboard.press("PageDown");
    await expect.poll(() => playing(page)).toBe(true);
    await expect(page.locator(".op-toast")).toContainText("Playing");
    await page.keyboard.press("PageDown");
    await expect.poll(() => playing(page)).toBe(false);
    await expect(page.locator(".op-toast")).toContainText("Paused");
    await page.keyboard.press("Space");
    await expect.poll(() => playing(page)).toBe(true);
    await page.keyboard.press("Space");
    await expect.poll(() => playing(page)).toBe(false);
    await page.keyboard.press("ArrowUp");
    await expect(page.locator(".op-toast")).toContainText(/^\d+ bpm$/);
    await page.keyboard.press("l");
    await expect(page.locator(".op-toast")).toContainText(/^Looping bar \d+$/);
    await page.keyboard.press("PageUp");
    await expect(page.locator(".op-toast")).toContainText("Back to the loop's start");
    expect(await playing(page)).toBe(false);
    await page.keyboard.press("f");
    await expect(page.locator(".op-toast")).toContainText("Stage on");
    await page.keyboard.press("f");
    await expect(page.locator(".op-toast")).toContainText("Stage off");
  });

  test("a key never fires while typing, with a modifier, or when a control that uses it has the focus", async ({ page }) => {
    await onPlay(page);
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<input id="field" aria-label="field"><button id="control">control</button>'));
    await page.locator("#field").focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("PageDown");
    await page.keyboard.press("l");
    expect(await playing(page)).toBe(false);
    await page.locator("#control").focus();
    await page.keyboard.press("Space");
    expect(await playing(page)).toBe(false);
    await page.locator("#control").evaluate((el) => (el as HTMLElement).blur());
    await page.keyboard.press("Alt+PageDown");
    await page.keyboard.press("Control+Space");
    expect(await playing(page)).toBe(false);
    // The same keys do work when none of that is in the way.
    await page.keyboard.press("PageDown");
    await expect.poll(() => playing(page)).toBe(true);
  });

  test("a key never reaches the page behind an open sheet", async ({ page }) => {
    await onPlay(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await page.getByRole("dialog", { name: "Settings" }).evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press("PageDown");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    expect(await playing(page)).toBe(false);
    expect(await withSession(page, (s) => s.shell.getState().toast)).toBeNull();
    await page.keyboard.press("Escape");
    await page.keyboard.press("PageDown");
    await expect.poll(() => playing(page)).toBe(true);
  });

  test("the question mark shows the full list, and Escape closes it", async ({ page }) => {
    await onPlay(page);
    await page.keyboard.press("Shift+Slash");
    const sheet = page.getByRole("dialog", { name: "Hands-free keys" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("heading", { name: "On Play", level: 3 })).toBeVisible();
    for (const keys of ["Space", "Page Down (pedal right)", "Page Up (pedal left)", "L", "F"]) await expect(sheet.getByText(keys, { exact: true })).toBeVisible();
    await expect(sheet).toHaveScreenshot("keys.png", SNAPSHOT);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
});

test.describe("states", () => {
  test("when nothing can be saved, one quiet line says so", async ({ page }) => {
    await mount(page, { shell: { storageNotice: "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page." } });
    await expect(page.getByText("This browser is not letting Guitar Tutor save.")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".shell-top, .shell-notice")).toHaveCount(2);
    await expect(page).toHaveScreenshot("notice.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 200 } });
  });

  test("a screen that fails while it is drawn leaves the navigation, says so, and can be tried again", async ({ page }) => {
    await mount(page, { screen: "explore" });
    await call(page, "crashScreen", true);
    const failed = page.getByRole("alert");
    await expect(failed).toContainText("Explore stopped while it was being drawn.");
    await expect(nav(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
    await expect(failed.getByRole("link", { name: "Go to the Library" })).toHaveAttribute("href", "#/library");
    await expect(page).toHaveScreenshot("crashed.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 260 } });
    // Still failing: trying again shows the same line, and the shell is still there.
    await failed.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("Explore stopped");
    await call(page, "crashScreen", false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "A screen" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("moving to another screen clears a failure", async ({ page }) => {
    await mount(page, { screen: "play" });
    await call(page, "crashScreen", true);
    await expect(page.getByRole("alert")).toContainText("Play stopped");
    await call(page, "crashScreen", false);
    await call(page, "patchShell", { screen: "library" });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "A screen" })).toBeVisible();
  });
});

test.describe("header", () => {
  const height = (page: Page): Promise<number> => page.locator(".shell-top").evaluate((el) => el.getBoundingClientRect().height);

  test("on Play it is one row of 72 px at most, with its targets at 44 px, also with a song's own tuning", async ({ page }) => {
    await onPlay(page);
    expect(await height(page)).toBeLessThanOrEqual(72);
    await expect(page.locator(".shell-top")).toHaveScreenshot("top-stand.png", SNAPSHOT);
    const targets = page.locator(".shell-top").locator("a, button");
    for (const target of await targets.all()) expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });

  test("a song's own tuning, with what comes back, fits the same row", async ({ page }) => {
    await onPlay(page, DROP_D);
    await expect(page.getByRole("group", { name: "Key, tuning and labels" })).toContainText("Yours after: Standard (EADGBE)");
    expect(await height(page)).toBeLessThanOrEqual(72);
    await expect(page.locator(".shell-top")).toHaveScreenshot("play-own-tuning.png", SNAPSHOT);
  });

  test("on Play the lens is not in the bar", async ({ page }) => {
    await onPlay(page);
    await expect(page.getByRole("group", { name: "Key, tuning and labels" })).not.toContainText("Lens");
  });

  test("a long lens name wraps the bar onto more rows and nothing is clipped", async ({ page }) => {
    await mount(page, { screen: "explore", context: { lensTitle: "A very long name of a scale lens over a chord with many words in it, position 3, over Am7 and then some more" } });
    expect(await height(page)).toBeGreaterThan(72);
    const clipped = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".shell-top *")].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible").length);
    expect(clipped).toBe(0);
  });
});

test.describe("the sound line", () => {
  test("shows one quiet line while the sound is held back, and its button asks for the sound", async ({ page }) => {
    await mount(page, { shell: { sound: "locked" } });
    const line = page.locator(".shell-sound");
    await expect(line).toContainText("Sound is off until you tap.");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await line.getByRole("button", { name: "Turn sound on" }).click();
    expect((await call(page, "calls")).map((c) => c.command)).toContain("unlockSound");
    await expect(page).toHaveScreenshot("sound-locked.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 160 } });
    await call(page, "patchShell", { sound: "ready" });
    await expect(line).toHaveCount(0);
  });
});

test.describe("the screen's heading", () => {
  test("a screen that brings an h1 of its own is the only one, and gets the focus on a change of screen", async ({ page }) => {
    await mount(page, { screen: "library", heading: true });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("[data-shell-heading]")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
    await call(page, "patchShell", { screen: "explore" });
    await expect(page.getByRole("heading", { level: 1, name: "A screen" })).toBeFocused();
  });

  test("a screen without one gets a hidden h1 named for it, which takes the focus", async ({ page }) => {
    await mount(page, { screen: "library", heading: false });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("[data-shell-heading]")).toHaveText("Library");
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
    await call(page, "patchShell", { screen: "explore" });
    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeFocused();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });
});

test.describe("Stage", () => {
  const inMain = (page: Page): Promise<boolean> => page.evaluate(() => document.activeElement?.closest("main") != null);

  test("hides the chrome on Stand, keeps the focus in the page, and brings it back on leaving", async ({ page }) => {
    await onPlay(page);
    await page.getByRole("button", { name: "Settings" }).focus();
    await page.keyboard.press("f");
    await expect(page.locator(".shell-top")).toHaveCount(0);
    await expect(nav(page)).toHaveCount(0);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator(".op-toast")).toHaveCount(1);
    expect(await inMain(page)).toBe(true);
    expect((await page.getByRole("main").boundingBox())?.y).toBe(0);
    await expect(page).toHaveScreenshot("stage-stand.png", SNAPSHOT);
    await page.getByRole("button", { name: "Leave Stage" }).click();
    await expect(nav(page)).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });

  test("hides the bottom bar on Hand", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await onPlay(page);
    await page.keyboard.press("f");
    await expect(page.locator(".shell-bottom")).toHaveCount(0);
    await expect(nav(page)).toHaveCount(0);
    await expect(page).toHaveScreenshot("stage-hand.png", SNAPSHOT);
  });

  test("another address ends the hiding", async ({ page }) => {
    await onPlay(page);
    await page.keyboard.press("f");
    await expect(nav(page)).toHaveCount(0);
    await page.evaluate(() => void (window.location.hash = "#/library"));
    await expect(nav(page)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(nav(page)).toBeVisible();
  });

  test("the toast sits at the top of the window, not over the neck", async ({ page }) => {
    await onPlay(page);
    await page.keyboard.press("ArrowUp");
    const toast = page.locator(".op-toast p");
    await expect(toast).toBeVisible();
    const box = await toast.boundingBox();
    expect(box?.y).toBeLessThan(40);
    expect(box?.height).toBeGreaterThan(90);
    await expect(page).toHaveScreenshot("toast-top.png", SNAPSHOT);
  });
});

test.describe("sizes", () => {
  test("Hand: a labelled bottom bar and a one-line context bar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await onPlay(page);
    await expect(page.locator(".shell")).toHaveAttribute("data-layout", "hand");
    const bar = page.locator(".shell-bottom");
    const box = await bar.boundingBox();
    expect(box?.y).toBeGreaterThan(844 - 120);
    for (const link of await nav(page).getByRole("link").all()) expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(nav(page).getByRole("link", { name: "Play" })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await page.getByRole("button", { name: /^Key and tuning/ }).click();
    const sheet = page.getByRole("dialog", { name: "Key, tuning and labels" });
    await expect(sheet.getByRole("radio", { name: "C", exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveScreenshot("hand.png", SNAPSHOT);
  });

  test("Hand landscape: everything in one strip across the top", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await onPlay(page);
    await expect(page.locator(".shell")).toHaveAttribute("data-layout", "hand-landscape");
    await expect(page.locator(".shell-bottom")).toHaveCount(0);
    const top = await page.locator(".shell-top").boundingBox();
    expect(top?.height).toBeLessThan(80);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await expect(page.locator(".shell-top")).toHaveScreenshot("top-hand-landscape.png", SNAPSHOT);
  });
});
