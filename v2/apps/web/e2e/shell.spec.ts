import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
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
    await expect(bar.getByText("From the song")).toHaveCount(1);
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
    await sheet.getByRole("button", { name: "Minus, lower string 6 by a semitone" }).click();
    await expect(sheet.getByRole("group", { name: "String 6, D#2" })).toBeVisible();
    await sheet.getByRole("button", { name: "Increase capo" }).click();
    await sheet.getByRole("radio", { name: "Left-handed" }).check();
    await sheet.getByRole("radio", { name: "Note names" }).check();
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).fill("120");
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).press("Enter");
    const kept = await withSession(page, (s) => ({ settings: s.shell.getState().settings, capo: s.shell.getState().context.vm.capo, preset: s.shell.getState().context.tuningId }));
    expect(kept).toEqual({ settings: { handedness: "left", latencyMs: 120, labels: "note", shortcutKeys: "all", theme: "system" }, capo: 1, preset: null });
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
    await expect(measuring).toContainText("3 taps, 5 to go");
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
    await expect(ask).toContainText("profile.json will replace your settings, practice log, best tempos and saved views.");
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
    await expect(sheet.locator(".op-field-error").filter({ hasText: "This is not a Guitar Tutor profile, so nothing was changed." })).toBeVisible();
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
    await expect(page.locator(".shell-news")).toHaveText("Stand view on");
    await expect(page.locator(".op-toast p")).toHaveCount(0);
    await page.keyboard.press("f");
    await expect(page.locator(".shell-news")).toHaveText("Stand view off");
    await expect(page.locator(".op-toast p")).toHaveCount(0);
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
    await expect(page.getByRole("alert")).toContainText("Explore stopped again");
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
    await expect(page.getByRole("group", { name: "Key, tuning and labels" })).not.toContainText("Showing");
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

  test("a screen without one gets a hidden h1 named for it, and the main landmark, with a visible outline, takes the focus", async ({ page }) => {
    await mount(page, { screen: "library", heading: false });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("[data-shell-heading]")).toHaveText("Library");
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
    await call(page, "patchShell", { screen: "explore" });
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toHaveCount(1);
    const outline = await page.getByRole("main").evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) }));
    expect(outline.style).not.toBe("none");
    expect(outline.width).toBeGreaterThanOrEqual(2);
  });

  test("a change of address that leaves the screen as it is does not take the focus later", async ({ page }) => {
    await onPlay(page);
    await nav(page).getByRole("link", { name: "Play" }).click();
    await page.keyboard.press("f");
    await expect(page.locator(".shell-top")).toHaveCount(0);
    // Play puts the focus on its own Leave Stage button; the stale address change must not pull it to the heading.
    await expect(page.getByRole("button", { name: "Leave stand view" })).toBeFocused();
    await expect(page.locator("h1:focus")).toHaveCount(0);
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
    // The outline that shows where the focus went is not part of the picture of Stage.
    await page.getByRole("main").evaluate((el) => el.blur());
    await expect(page).toHaveScreenshot("stage-stand.png", SNAPSHOT);
    await page.getByRole("button", { name: "Leave stand view" }).click();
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

const settings = async (page: Page): Promise<Locator> => {
  await page.getByRole("button", { name: "Settings" }).click();
  return page.getByRole("dialog", { name: "Settings" });
};

const IDLE = { running: false, taps: 0, tapsNeeded: 8, suggestedMs: null, message: null };
const RUNNING = { ...IDLE, running: true };

test.describe("the letter and arrow keys", () => {
  test("turned off in Settings, only Space and the pedal keys work, and ? shows no list; the list stays in Settings", async ({ page }) => {
    await onPlay(page);
    const sheet = await settings(page);
    const box = sheet.getByRole("checkbox", { name: "Letter and arrow keys" });
    await expect(box).toBeChecked();
    await expect(sheet.getByText(/only Space and the pedal keys/)).toBeVisible();
    await box.uncheck();
    expect(await withSession(page, (s) => s.shell.getState().settings.shortcutKeys)).toBe("pedal");
    await expect(sheet.locator(".shell-keys")).not.toContainText("Up or Right arrow");
    await expect(sheet.locator(".shell-keys")).toContainText("Page Down");
    await sheet.getByRole("button", { name: "Close" }).click();
    await page.getByRole("main").focus();
    const speed = (): Promise<number | undefined> => withSession(page, (s) => s.play.getState().transport?.speed);
    const before = await speed();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("l");
    await page.keyboard.press("?");
    expect(await speed()).toBe(before);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press(" ");
    expect(await playing(page)).toBe(true);
    await page.keyboard.press("PageDown");
    expect(await playing(page)).toBe(false);
    // And on again: the arrows and the question mark come back.
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("checkbox", { name: "Letter and arrow keys" }).check();
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("main").focus();
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Hands-free keys" })).toBeVisible();
  });
});

test.describe("quiet news", () => {
  test("the notice and the sound line are put into a status container that was already on the page", async ({ page }) => {
    await mount(page, {});
    await page.evaluate(() => void ((window as unknown as { __says: Element | null }).__says = document.querySelector(".shell-says")));
    await call(page, "patchShell", { storageNotice: "Changes will not be kept.", sound: "locked" });
    expect(await page.evaluate(() => document.querySelector(".shell-says") === (window as unknown as { __says: Element | null }).__says)).toBe(true);
    // The visible lines are there at once, as plain text; the region gets them half a second later.
    await expect(page.getByText("Changes will not be kept.")).toBeVisible();
    expect(await page.locator(".shell-says").textContent()).toBe("");
    await expect(page.locator(".shell-says")).toContainText("Sound is off until you tap.", { timeout: 2000 });
    await expect(page.locator(".shell-says")).toContainText("Changes will not be kept.");
    await expect(page.getByRole("status").filter({ hasText: "Turn sound on" })).toHaveCount(0);
    // The visible line is read once: it is not itself a live region.
    expect(await page.locator(".shell-notice").evaluate((el) => el.closest("[role=status]") === null)).toBe(true);
  });

  test("passing news has a region of its own, so that it does not make the lasting lines read again", async ({ page }) => {
    await mount(page, { shell: { storageNotice: "Changes will not be kept." } });
    await expect(page.locator(".shell-says")).toContainText("Changes will not be kept.", { timeout: 2000 });
    await page.evaluate(() => {
      const log: string[] = [];
      new MutationObserver((list) => void list.forEach((m) => log.push(m.target.nodeName))).observe(document.querySelector(".shell-says") as Element, { subtree: true, childList: true, characterData: true });
      (window as unknown as { __log: string[] }).__log = log;
    });
    await call(page, "patchShell", { said: { id: 1, text: "Stand view on" } });
    await expect(page.locator(".shell-news")).toHaveText("Stand view on");
    expect(await page.evaluate(() => (window as unknown as { __log: string[] }).__log.length)).toBe(0);
  });

  test("when the sound line goes while its button has the focus, the focus goes to Play's button, else to the screen", async ({ page }) => {
    await mount(page, { shell: { sound: "locked" }, playButton: true });
    await page.getByRole("button", { name: "Turn sound on" }).focus();
    await call(page, "patchShell", { sound: "ready" });
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeFocused();

    await mount(page, { shell: { sound: "locked" } });
    await page.getByRole("button", { name: "Turn sound on" }).focus();
    await call(page, "patchShell", { sound: "ready" });
    await expect(page.getByRole("main")).toBeFocused();

    await mount(page, { shell: { sound: "locked" }, playButton: true });
    await nav(page).getByRole("link", { name: "Library" }).focus();
    await call(page, "patchShell", { sound: "ready" });
    await expect(nav(page).getByRole("link", { name: "Library" })).toBeFocused();
  });
});

test.describe("the sound delay, with the keyboard and a screen reader", () => {
  test("the focus follows each step of a measurement", async ({ page }) => {
    await mount(page, { screen: "library" });
    const sheet = await settings(page);
    const start = sheet.getByRole("button", { name: "Measure it by tapping" });
    await start.click();
    await call(page, "patchShell", { calibration: RUNNING });
    await expect(sheet.getByRole("button", { name: "Tap", exact: true })).toBeFocused();

    await sheet.getByRole("button", { name: "Cancel" }).click();
    await call(page, "patchShell", { calibration: IDLE });
    await expect(start).toBeFocused();

    await start.click();
    await call(page, "patchShell", { calibration: { ...RUNNING, taps: 8, tapsNeeded: 0 } });
    await sheet.getByRole("button", { name: "Done" }).click();
    await call(page, "patchShell", { calibration: { ...IDLE, suggestedMs: 40 } });
    await expect(sheet.getByRole("button", { name: "Use +40 ms" })).toBeFocused();
    await sheet.getByRole("button", { name: "Use +40 ms" }).click();
    await call(page, "patchShell", { calibration: IDLE });
    await expect(sheet.getByRole("slider", { name: "Sound delay" })).toBeFocused();

    await start.click();
    await call(page, "patchShell", { calibration: { ...RUNNING, taps: 8, tapsNeeded: 0 } });
    await sheet.getByRole("button", { name: "Done" }).click();
    await call(page, "patchShell", { calibration: { ...IDLE, suggestedMs: 40 } });
    await sheet.getByRole("button", { name: "Keep mine" }).click();
    await call(page, "patchShell", { calibration: IDLE });
    await expect(start).toBeFocused();
  });

  test("Tap counts a pointer press, a key press and a click from a screen reader once each, and says the count politely", async ({ page }) => {
    await mount(page, { screen: "library", shell: { calibration: RUNNING } });
    const sheet = await settings(page);
    const tap = sheet.getByRole("button", { name: "Tap", exact: true });
    const taps = async (): Promise<number> => (await call(page, "calls")).filter((c) => c.command === "tapCalibration").length;
    await tap.click();
    expect(await taps()).toBe(1);
    await tap.focus();
    await page.keyboard.press(" ");
    expect(await taps()).toBe(2);
    await page.keyboard.press("Enter");
    expect(await taps()).toBe(3);
    await tap.evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    expect(await taps()).toBe(4);
    await call(page, "patchShell", { calibration: { ...RUNNING, taps: 3, tapsNeeded: 5 } });
    // The count is shown, and not announced on every tap over the click: only that it is enough, once.
    const region = sheet.locator(".shell-sheet-says");
    await expect(sheet.getByText("3 taps, 5 to go")).toBeVisible();
    await expect(region).not.toContainText("taps");
    await call(page, "patchShell", { calibration: { ...RUNNING, taps: 8, tapsNeeded: 0 } });
    await expect(region).toContainText("enough");
    await expect(sheet.locator("[role=status]").filter({ hasText: "8 taps" })).toHaveCount(0);
  });

  test("Settings has one permanent region for what it says, and no other live region of its own", async ({ page }) => {
    await mount(page, { screen: "library" });
    const sheet = await settings(page);
    await expect(sheet.locator(".shell-sheet-says")).toHaveCount(1);
    await expect(sheet.locator(".shell-settings [role=status], .shell-settings [role=alert]")).toHaveCount(1);
  });
});

test.describe("replacing your data", () => {
  const profile = async (page: Page, sheet: Locator, info: TestInfo): Promise<string> => {
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Save a copy to a file" }).click();
    const path = info.outputPath("profile.json");
    await (await download).saveAs(path);
    return path;
  };
  const picker = (sheet: Locator): Locator => sheet.locator('input[type="file"]');

  test("the sentence belongs to both buttons, and the sheet says what happened and puts the focus back on Load a saved copy", async ({ page }, info) => {
    await openApp(page);
    const sheet = await settings(page);
    await expect(sheet.getByText("The copy holds your settings, practice log, best tempos and saved views, not your songs.")).toBeVisible();
    const path = await profile(page, sheet, info);
    await picker(sheet).setInputFiles(path);
    const ask = sheet.getByRole("group", { name: "Replace your data?" });
    const sentence = await ask.locator("p").getAttribute("id");
    expect(sentence).not.toBeNull();
    for (const name of ["Replace my data", "Keep my data"]) await expect(ask.getByRole("button", { name })).toHaveAttribute("aria-describedby", sentence ?? "");
    await ask.getByRole("button", { name: "Keep my data" }).click();
    await expect(picker(sheet)).toBeFocused();
    await expect(sheet.locator(".shell-sheet-says").filter({ hasText: "Kept your data." })).toHaveCount(1);

    await picker(sheet).setInputFiles(path);
    await ask.getByRole("button", { name: "Replace my data" }).click();
    await expect(picker(sheet)).toBeFocused();
    await expect(sheet.locator(".shell-sheet-says").filter({ hasText: "Your data was replaced with profile.json." })).toHaveCount(1);
    // Said once: the sheet says it, and no large message comes up as well.
    await expect(page.locator(".op-toast p")).toHaveCount(0);

    await picker(sheet).setInputFiles({ name: "not-a-profile.json", mimeType: "application/json", buffer: Buffer.from('{"hello": 1}') });
    await ask.getByRole("button", { name: "Replace my data" }).click();
    await expect(sheet.locator(".op-field-error").filter({ hasText: "This is not a Guitar Tutor profile, so nothing was changed." })).toBeVisible();
    await expect(picker(sheet)).toBeFocused();
  });

  test("a long file name with direction marks is cleaned, cut at 80 characters, and wraps inside the sheet", async ({ page }) => {
    await openApp(page);
    const sheet = await settings(page);
    const name = `${"long-name-".repeat(20)}\u202Eexe.json`;
    await picker(sheet).setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from("{}") });
    const shown = await sheet.locator(".shell-confirm bdi").textContent();
    expect([...(shown ?? "")].length).toBeLessThanOrEqual(80);
    expect(shown).not.toContain("\u202E");
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test.describe("after a crash", () => {
  test("Try again says it differently each time it fails, and puts the focus on the heading when it works", async ({ page }) => {
    await mount(page, { screen: "explore" });
    await call(page, "crashScreen", true);
    const alert = page.getByRole("alert");
    const first = await alert.textContent();
    await alert.getByRole("button", { name: "Try again" }).click();
    const second = await alert.textContent();
    await alert.getByRole("button", { name: "Try again" }).click();
    const third = await alert.textContent();
    expect(new Set([first, second, third]).size).toBe(3);
    await call(page, "crashScreen", false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "A screen" })).toBeFocused();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });

  test("with no heading of its own the screen gets the focus on the main landmark, and one hidden heading", async ({ page }) => {
    await mount(page, { screen: "explore", heading: false });
    await call(page, "crashScreen", true);
    await call(page, "crashScreen", false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });
});

test.describe("tuning a string", () => {
  test("the buttons are named for what is on them, and the new note is announced", async ({ page }) => {
    await openApp(page);
    const sheet = await settings(page);
    await expect(sheet.getByRole("button", { name: "Plus, raise string 6 by a semitone" })).toBeVisible();
    await sheet.getByRole("button", { name: "Plus, raise string 6 by a semitone" }).click();
    await expect(sheet.locator(".shell-sheet-says").filter({ hasText: "String 6 is now F" })).toHaveCount(1);
  });
});

test.describe("narrow windows and large text", () => {
  for (const width of [320, 390]) {
    test(`at ${String(width)} px wide with 200% text the navigation and the Settings sheet do not scroll sideways, and Close shows`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await openApp(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      const wide = (): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(await wide()).toBe(false);
      for (const link of await nav(page).getByRole("link").all()) {
        const box = await link.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
        expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      }
      const sheet = await settings(page);
      expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const close = await sheet.getByRole("button", { name: "Close" }).boundingBox();
      expect(close?.x).toBeGreaterThanOrEqual(0);
      expect((close?.x ?? 0) + (close?.width ?? 0)).toBeLessThanOrEqual(width);
      const outside = await sheet.evaluate((el, w) => [...el.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > w + 0.5).length, width);
      expect(outside).toBe(0);
    });
  }

  // Every screen, the navigation and the settings with 200% text: nothing scrolls sideways, no text is cut, and nothing sticks out of the window. What
  // lies past the window's edge is allowed only inside a box that is itself in the window and clips it (the tab's page) or scrolls it on purpose (a neck
  // named as scrolling sideways), and then all of it can be scrolled to.
  for (const size of [
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 640, height: 360 },
  ]) {
    test(`every screen and the settings at ${String(size.width)} by ${String(size.height)} with 200% text: nothing scrolls sideways or sticks out, no word is broken`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(size);
      await onPlay(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const check = async (where: string, within: string): Promise<void> => {
        const found = await page.evaluate((root) => {
          const width = window.innerWidth;
          const name = (el: Element): string => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "")} ${(el.textContent ?? "").trim().slice(0, 20)}`;
          const inWindow = (b: DOMRect): boolean => b.left >= -0.5 && b.right <= width + 0.5;
          const out: string[] = [];
          for (const el of document.querySelectorAll(`${root} *`)) {
            const b = el.getBoundingClientRect();
            // Text for screen readers only is a box of one pixel, put where it is never seen.
            if (b.width <= 1 || b.height <= 1 || inWindow(b)) continue;
            let ok = false;
            for (let up = el.parentElement; up !== null && up !== document.body; up = up.parentElement) {
              // A drawing clips to its own box, which is checked as an element of its own.
              if (up instanceof SVGElement) continue;
              const style = getComputedStyle(up);
              if (style.overflowX === "visible") continue;
              const box = up.getBoundingClientRect();
              if (!inWindow(box)) break;
              if (style.overflowX === "hidden" || style.overflowX === "clip") ok = true;
              else {
                // A box that scrolls sideways says so, and all of what is in it can be reached.
                const named = up.getAttribute("role") === "region" && (up.getAttribute("aria-label") ?? "") !== "";
                const reach = b.left >= box.left - up.scrollLeft - 0.5 && b.right <= box.left - up.scrollLeft + up.scrollWidth + 0.5;
                ok = named && reach;
              }
              break;
            }
            if (!ok) out.push(`${name(el)} ${String(Math.round(b.left))} to ${String(Math.round(b.right))}`);
          }
          const cut = [...document.querySelectorAll(`${root} button, ${root} a, ${root} h1, ${root} h2, ${root} p, ${root} output, ${root} label, ${root} legend`)]
            .filter((el) => el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible")
            .map(name);
          // A word is never broken across lines: each word of a link or a button is on one line.
          const broken = [...document.querySelectorAll(`${root} a, ${root} button`)]
            .filter((el) => el.getBoundingClientRect().width > 1)
            .filter((el) =>
              (el.textContent ?? "")
                .split(/\s+/)
                .filter((w) => w.length > 1)
                .some((word) => {
                  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
                    const text = node.textContent ?? "";
                    const at = text.indexOf(word);
                    if (at < 0) continue;
                    const range = document.createRange();
                    range.setStart(node, at);
                    range.setEnd(node, at + word.length);
                    const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
                    return tops.size > 1;
                  }
                  return false;
                }),
            )
            .map(name);
          return { sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, out: out.slice(0, 6), cut: cut.slice(0, 6), broken: broken.slice(0, 6) };
        }, within);
        expect(found.sideways, `${where}: no scrolling sideways`).toBeLessThanOrEqual(0);
        expect(found.out, `${where}: nothing sticks out of the window`).toEqual([]);
        expect(found.cut, `${where}: no text cut in its box`).toEqual([]);
        expect(found.broken, `${where}: no word broken across lines`).toEqual([]);
      };
      for (const screen of ["play", "explore", "practice", "library"] as const) {
        await page.evaluate((name) => void (window.location.hash = `#/${name}`), screen);
        await page.waitForTimeout(300);
        await page.evaluate(() => window.scrollTo(0, 0));
        await check(screen, ".shell");
        if (screen === "play") {
          // The neck is in the first screen, not under it: 100 px of it at the least, above the bar of places where that lies over the window.
          const neck = await page.locator("svg[data-neck]").boundingBox();
          const foot = await page.evaluate(() => {
            const bar = document.querySelector(".shell-bottom");
            return bar !== null && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().top : window.innerHeight;
          });
          expect(foot - (neck?.y ?? Number.POSITIVE_INFINITY), "100 px of the neck in the first screen").toBeGreaterThanOrEqual(100);
        }
      }
      const sheet = await settings(page);
      await expect(sheet).toBeVisible();
      await check("settings", "dialog[open]");
      await sheet.getByRole("button", { name: "Close" }).click();
    });
  }

  // The screens' own rules for a narrow room follow the text size, as the shell's class does: no rule of a screen reads the window in pixels.
  test("with 200% text a wide window takes the screens' narrow rules: Play's facts in two columns, the Library's rows stacked", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await onPlay(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector(".play-facts") as Element).display)).toBe("grid");
    await page.evaluate(() => void (window.location.hash = "#/library"));
    await expect(page.locator(".lib-open").first()).toBeVisible();
    const tracks = await page.locator(".lib-open").first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(tracks, "a Library row is one column").toBe(1);
  });

  // The header is one row where there is room for it: at 1440 and 1180 on every screen.
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1180, height: 820 },
  ]) {
    test(`the header is one row at ${String(size.width)} by ${String(size.height)} on every screen`, async ({ page }) => {
      await page.setViewportSize(size);
      await onPlay(page);
      for (const screen of ["play", "explore", "practice", "library"] as const) {
        await page.evaluate((name) => void (window.location.hash = `#/${name}`), screen);
        await page.waitForTimeout(200);
        const rows = await page.evaluate(() => {
          const top = document.querySelector(".shell-top");
          if (top === null) return 0;
          // One row: every part overlaps every other one up and down.
          const boxes = [...top.children].map((c) => c.getBoundingClientRect()).filter((b) => b.height > 0);
          return Math.max(...boxes.map((b) => b.top)) < Math.min(...boxes.map((b) => b.bottom)) ? 1 : 2;
        });
        expect(rows, `${screen}: the header's parts are in one row`).toBe(1);
      }
    });
  }

  test("in a short window with 200% text the header scrolls away and leaves the height to the screen", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await onPlay(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const top = page.locator(".shell-top");
    expect(await top.evaluate((el) => getComputedStyle(el).position)).toMatch(/^(static|relative)$/);
    const height = (await top.boundingBox())?.height ?? 0;
    await page.evaluate((y) => window.scrollTo(0, y), height);
    const box = await top.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(1);
    const main = await page.getByRole("main").boundingBox();
    expect(main?.y).toBeLessThanOrEqual(1);
    // And at the top of the page it takes no more than half the window.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(height, "the header is no more than half the window").toBeLessThanOrEqual(180);
  });

  test("at 390 px wide with 200% text the navigation fits the window, each link in its box", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await onPlay(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const over = await nav(page).evaluate((el) =>
      [el, ...el.querySelectorAll("*")]
        .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1)
        .map((e) => `${e.tagName.toLowerCase()} ${(e.textContent ?? "").slice(0, 20)}`),
    );
    expect(over).toEqual([]);
  });
});

test.describe("messages stay", () => {
  test("a message is still on the screen after three and a half seconds, and gone by itself", async ({ page }) => {
    await onPlay(page);
    await page.getByRole("main").focus();
    await page.keyboard.press("ArrowUp");
    const toast = page.locator(".op-toast p");
    await expect(toast).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(toast).toBeVisible();
    await expect(toast).toBeHidden({ timeout: 3000 });
  });
});

test.describe("a page that is not there", () => {
  test("is a page of its own with a title and a heading that has the focus, a way to Play and the Library, and no harness", async ({ page }) => {
    await page.goto("/#/nowhere");
    await expect(page).toHaveTitle("Page not found | Guitar Tutor");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeFocused();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Go to Play" })).toHaveAttribute("href", "#/play");
    await expect(page.getByRole("link", { name: "Go to the Library" })).toHaveAttribute("href", "#/library");
    await expect(page.getByRole("link", { name: /harness|reference/i })).toHaveCount(0);
    await expect(page).toHaveScreenshot("not-found.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 300 } });
  });
});

test.describe("focus and names that were off", () => {
  test("a Try again that fails again keeps the focus on Try again", async ({ page }) => {
    await mount(page, { screen: "explore" });
    await call(page, "crashScreen", true);
    const again = page.getByRole("button", { name: "Try again" });
    await again.click();
    await expect(page.getByRole("alert")).toContainText("stopped again");
    await expect(again).toBeFocused();
    await again.click();
    await expect(again).toBeFocused();
  });

  test("a screen that fails the moment it is reached is named for the address, not for the screen before it", async ({ page }) => {
    await mount(page, { screen: "play", route: "explore" });
    await call(page, "crashScreen", true);
    await expect(page.getByRole("alert")).toContainText("Explore stopped while it was being drawn.");
    await expect(page.getByRole("alert")).not.toContainText("Play");
  });

  test("after Page not found a link puts the focus on the new heading, and the first load of a page does not", async ({ page }) => {
    await page.goto("/#/library");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.goto("/#/nowhere");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeFocused();
    await page.getByRole("link", { name: "Go to the Library" }).click();
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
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
