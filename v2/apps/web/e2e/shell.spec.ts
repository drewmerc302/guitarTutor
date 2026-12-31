import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { MountOptions } from "../test/shell/support/mount";
import { openApp, withSession } from "./support/app";
import { leastTarget, settled } from "./support/layout";
import { rgb } from "./support/look";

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
const top = (page: Page): Locator => page.locator(".shell-top");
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
  test("the links go to the two places, the current one is marked by a bar as well as for a screen reader, and the title follows", async ({ page }) => {
    await openApp(page);
    await expect(page).toHaveTitle("Songs | Guitar Tutor");
    const bar = (name: string): Promise<string> => nav(page).getByRole("link", { name }).evaluate((el) => getComputedStyle(el).borderBottomColor);
    for (const [name, address] of [
      ["Practice", "practice"],
      ["Songs", "library"],
      ["Progress", "progress"],
    ] as const) {
      await nav(page).getByRole("link", { name }).click();
      await expect(page).toHaveURL(new RegExp(`#/${address}$`));
      await expect(page).toHaveTitle(`${name} | Guitar Tutor`);
      await expect(nav(page).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
      await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(1);
      // A bar under the current place in the color the look has for it (DX-03), and nothing visible under the others.
      expect(await bar(name)).toBe(rgb("bar-mark"));
      for (const other of ["Practice", "Songs", "Progress"].filter((n) => n !== name)) expect(await bar(other)).toBe("rgba(0, 0, 0, 0)");
    }
  });

  test("the title names the open song, and a change of screen puts the focus on the screen's heading", async ({ page }) => {
    await onPlay(page);
    const title = await withSession(page, (s) => s.play.getState().nowPlaying?.title ?? "");
    expect(title).not.toBe("");
    await expect(page).toHaveTitle(`${title} | Play along | Guitar Tutor`);
    await nav(page).getByRole("link", { name: "Practice" }).click();
    // The player keeps its song; the other pages do not name it.
    await expect(page).toHaveTitle("Practice | Guitar Tutor");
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

test.describe("top bar", () => {
  const screens = ["practice", "play", "library"] as const;

  test("holds Practice, Songs, Progress and Settings, in that order, and nothing else", async ({ page }) => {
    await openApp(page);
    await expect(nav(page).getByRole("link")).toHaveText(["Practice", "Songs", "Progress"]);
    await expect(top(page).getByRole("button")).toHaveText(["Settings"]);
    await expect(top(page).getByRole("combobox")).toHaveCount(0);
    await expect(top(page)).not.toContainText(/Key|Tuning|Capo|Lens|Labels/);
  });

  test("is one row of 44 px with the same places on every screen, and the bar never moves between them", async ({ page }) => {
    await onPlay(page);
    const shapes: string[] = [];
    for (const name of screens) {
      await page.evaluate((n) => void (window.location.hash = `#/${n}`), name);
      await expect(page).toHaveURL(new RegExp(`#/${name}$`));
      const shape = await top(page).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return JSON.stringify({ x: r.x, y: r.y, width: r.width, height: r.height, text: el.textContent, links: [...el.querySelectorAll("a")].map((a) => Math.round(a.getBoundingClientRect().x)) });
      });
      shapes.push(shape);
      // 44 px with a mouse, the same on every window (DX-01, DX-02).
      expect((JSON.parse(shape) as { height: number }).height).toBe(44);
    }
    // The current place is the only thing that differs, and it is a bar, not a different position.
    expect(new Set(shapes).size).toBe(1);
  });

  test("the volume in the bar is kept over a reload and is the sink's gain; its keys are not the app's", async ({ page }) => {
    // The sink's master gain is the first gain node the page's audio context makes.
    await page.addInitScript(() => {
      const make = AudioContext.prototype.createGain;
      AudioContext.prototype.createGain = function () {
        const node = make.call(this);
        (window as unknown as { master?: GainNode }).master ??= node;
        return node;
      };
    });
    const gain = (): Promise<number | undefined> => page.evaluate(() => (window as unknown as { master?: GainNode }).master?.gain.value);
    await onPlay(page);
    const slider = top(page).getByRole("slider", { name: "Volume" });
    const speed = (): Promise<number | undefined> => withSession(page, (s) => s.play.getState().transport?.speed);
    const before = await speed();
    await slider.focus();
    // The keys that would slow the piece and start it.
    for (const key of ["ArrowLeft", "ArrowDown", "PageDown", " ", "Home", "End", "PageUp"]) await page.keyboard.press(key);
    expect(await playing(page)).toBe(false);
    expect(await speed()).toBe(before);
    // A pointer lets go of the slider: after a drag, Space starts the piece.
    const box = (await slider.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
    await page.mouse.up();
    await expect(slider).not.toBeFocused();
    await page.keyboard.press(" ");
    await expect.poll(() => playing(page)).toBe(true);
    await slider.fill("50");
    await expect(slider).toHaveAttribute("aria-valuetext", "50%");
    await expect.poll(gain).toBeCloseTo(0.25, 2);
    await page.reload();
    await expect(slider).toHaveValue("50");
    await expect.poll(gain).toBeCloseTo(0.25, 2);
  });

  test("Settings opens from the bar as a command, and Close gives the focus back to it", async ({ page }) => {
    await openApp(page);
    const button = page.getByRole("button", { name: "Settings" });
    await button.click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await expect(sheet.getByRole("heading", { name: "Tuning and capo", level: 3 })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(button).toBeFocused();
  });

  test("a neck that is not in standard tuning says so beside it, and the readout opens Settings; a standard one says nothing", async ({ page }) => {
    await openApp(page, { hash: "#/practice/scales" });
    await expect(page.locator("[data-part=tuning-readout]")).toHaveCount(0);
    await withSession(page, (s) => s.shell.commands.setTuning("drop-d"));
    await withSession(page, (s) => s.shell.commands.setCapo(2));
    const readout = page.locator("[data-part=tuning-readout]").getByRole("button", { name: "Drop D, capo 2" });
    await expect(readout).toBeVisible();
    await readout.click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await expect(sheet.getByRole("combobox", { name: "Tuning" })).toHaveValue("drop-d");
    await sheet.getByRole("button", { name: "Close" }).click();
    // The same words beside the neck on Practice.
    await page.evaluate(() => void (window.location.hash = "#/practice/scales"));
    await expect(page.locator("[data-part=tuning-readout]").first()).toHaveText(/Drop D, capo 2/);
  });

  test("the labels row is beside the neck on Practice, and is the same choice as Settings has", async ({ page }) => {
    await openApp(page, { hash: "#/practice/scales" });
    const row = page.locator(".setup-labels").first();
    await row.getByRole("radio", { name: "Notes" }).check();
    expect(await withSession(page, (s) => s.shell.getState().settings.labels)).toEqual({ chords: "finger", scales: "note" });
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    const scales = sheet.getByRole("group", { name: "Scales, arpeggios and intervals" });
    await expect(scales.getByRole("radio", { name: "Notes" })).toBeChecked();
    await scales.getByRole("radio", { name: "Fingers" }).check();
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(row.getByRole("radio", { name: "Fingers" })).toBeChecked();
  });

  test("Play with a song's own tuning says so in its header, and says it differs from Settings", async ({ page }) => {
    await openApp(page, { fixtures: [DROP_D] });
    const [id = ""] = await withSession(page, (s) => s.ready.then(() => s.library.getState().rows.map((r) => r.id)));
    await withSession(page, (s, item) => s.library.commands.openItem(item), id);
    await quiet(page);
    await expect(page.locator(".play-fact-tuning")).toContainText("Drop D, capo 2");
    await expect(page.locator("[data-part=tuning-differs]")).toContainText("Tuning differs from Settings (yours: Standard (EADGBE))");
    await expect(top(page).getByRole("button")).toHaveText(["Settings"]);
    await nav(page).getByRole("link", { name: "Songs" }).click();
    await expect(page.locator(".play-fact-tuning")).toHaveCount(0);
  });

  test("at 200% text the bar is at least 60 px, grows rather than being cut, and nothing sticks out sideways", async ({ page }) => {
    await openApp(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const row = await top(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { height: r.height, wide: el.scrollWidth > el.clientWidth + 1, page: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    expect(row.height).toBeGreaterThanOrEqual(60);
    expect({ wide: row.wide, page: row.page }).toEqual({ wide: false, page: false });
    await expect(top(page)).toHaveScreenshot("bar-200.png", SNAPSHOT);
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

  test("stays open, over a page that stays, when a song with its own tuning arrives under it", async ({ page }) => {
    await onPlay(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // The browser's storage answers late, as on a slow or busy device, so the sheet is open before the last song is back.
    await page.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        const request = open.apply(this, args);
        const listen = request.addEventListener.bind(request);
        Object.defineProperty(request, "onsuccess", { set: (then: (e: Event) => void) => listen("success", (e) => setTimeout(() => then.call(request, e), 2000)) });
        return request;
      };
    });
    await page.reload();
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await expect(sheet.getByRole("group", { name: "Each string" })).toBeVisible();
    await expect(sheet.getByText("This song brings its own tuning and capo.")).toBeVisible({ timeout: 10_000 });
    await expect(sheet.getByRole("group", { name: "Each string" })).toHaveCount(0);
    await expect(page.locator('[data-part="play"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("tunes a string, the capo, the hand, the labels and the delay, and the session keeps them", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    await sheet.getByRole("button", { name: "Minus, lower string 6 by a semitone" }).click();
    await expect(sheet.getByRole("group", { name: "String 6, D#2" })).toBeVisible();
    await sheet.getByRole("button", { name: "Increase capo" }).click();
    await sheet.getByRole("radio", { name: "Left-handed" }).check();
    await sheet.getByRole("group", { name: "Scales, arpeggios and intervals" }).getByRole("radio", { name: "Notes" }).check();
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).fill("120");
    await sheet.getByRole("textbox", { name: "Sound delay in ms, typed" }).press("Enter");
    const kept = await withSession(page, (s) => ({ settings: s.shell.getState().settings, capo: s.shell.getState().instrument.capo, preset: s.shell.getState().instrument.tuningId }));
    expect(kept).toEqual({ settings: { handedness: "left", latencyMs: 120, labels: { chords: "finger", scales: "note" }, shortcutKeys: "all", theme: "system" }, capo: 1, preset: null });
    await expect(sheet.getByRole("combobox", { name: "Tuning" })).toHaveValue("custom");
  });

  test("measures the sound delay by tapping, and ends the measurement when the sheet closes", async ({ page }) => {
    await onPlay(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await settled(page);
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

  test("saves a copy of everything, and asks before a file replaces it", async ({ page }, info) => {
    // The picture below shows the date the copy was saved on.
    await page.clock.setFixedTime(new Date("2026-12-30T12:00:00"));
    await openApp(page);
    await withSession(page, (s) => s.shell.commands.setHandedness("left"));
    await page.getByRole("button", { name: "Settings" }).click();
    await settled(page);
    const sheet = page.getByRole("dialog", { name: "Settings" });
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Back up to a file" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^guitar-tutor-backup-\d{4}-\d{2}-\d{2}\.gtbackup$/);
    const path = info.outputPath("copy.gtbackup");
    await file.saveAs(path);

    await sheet.getByRole("radio", { name: "Right-handed" }).check();
    await sheet.locator('input[type="file"]').setInputFiles(path);
    const ask = sheet.getByRole("group", { name: "Replace your data?" });
    await expect(ask).toContainText(/copy\.gtbackup was saved on \d{4}-\d{2}-\d{2}\. It has .*your settings\. They will replace yours\./);
    await expect(ask.getByRole("button", { name: "Keep my data" })).toBeFocused();
    await expect(sheet).toHaveScreenshot("settings-replace.png", SNAPSHOT);
    await ask.getByRole("button", { name: "Keep my data" }).click();
    await expect(ask).toHaveCount(0);
    expect(await withSession(page, (s) => s.shell.getState().settings.handedness)).toBe("right");

    await sheet.locator('input[type="file"]').setInputFiles(path);
    await ask.getByRole("button", { name: "Replace my data" }).click();
    await expect.poll(() => withSession(page, (s) => s.shell.getState().settings.handedness)).toBe("left");
  });

  test("the Songs page backs everything up to a file, and puts it back on a device that has nothing", async ({ page, browser }, info) => {
    await openApp(page, { fixtures: ["blues-12bar-bm"] });
    await page.getByRole("button", { name: "Back up or restore" }).click();
    const sheet = page.getByRole("dialog", { name: "Back up or restore" });
    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Back up to a file" }).click();
    const path = info.outputPath("copy.gtbackup");
    await (await download).saveAs(path);
    await expect(sheet.getByText(/^Backed up 1 song/).last()).toBeVisible();

    const other = await browser.newPage();
    await openApp(other);
    await other.getByRole("button", { name: "Back up or restore" }).click();
    const there = other.getByRole("dialog", { name: "Back up or restore" });
    await there.locator("input[type=file]").setInputFiles(path);
    await there.getByRole("button", { name: "Replace my data" }).click();
    await expect(there.getByText("Your data was replaced with copy.gtbackup.").last()).toBeVisible();
    await there.getByRole("button", { name: "Close" }).click();
    await expect(other.locator(".lib-row")).toHaveCount(1);
    await other.close();
  });

  test("a file that is not a profile changes nothing and says so", async ({ page }, info) => {
    await openApp(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Settings" });
    const path = info.outputPath("not-a-profile.json");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path, '{"hello": 1}');
    await sheet.locator('input[type="file"]').setInputFiles(path);
    await expect(sheet.locator(".op-field-error").filter({ hasText: "This is not a copy saved by Guitar Tutor, so nothing was changed." })).toBeVisible();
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
    await mount(page, { screen: "practice" });
    await call(page, "crashScreen", true);
    const failed = page.getByRole("alert");
    await expect(failed).toContainText("Practice stopped while it was being drawn.");
    await expect(nav(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
    await expect(failed.getByRole("link", { name: "Go to your songs" })).toHaveAttribute("href", "#/library");
    await expect(page).toHaveScreenshot("crashed.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 260 } });
    // Still failing: trying again shows the same line, and the shell is still there.
    await failed.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toContainText("Practice stopped again");
    await call(page, "crashScreen", false);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "A screen" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("moving to another screen clears a failure", async ({ page }) => {
    await mount(page, { screen: "play" });
    await call(page, "crashScreen", true);
    await expect(page.getByRole("alert")).toContainText("Play along stopped");
    await call(page, "crashScreen", false);
    await call(page, "patchShell", { screen: "library" });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "A screen" })).toBeVisible();
  });
});

test.describe("header", () => {
  const height = (page: Page): Promise<number> => page.locator(".shell-top").evaluate((el) => el.getBoundingClientRect().height);

  test("on Play it is one row of 44 px, with its targets as tall as the density asks", async ({ page }) => {
    await onPlay(page);
    // 44 px with a mouse, on every window (DX-01, DX-02).
    expect(await height(page)).toBe(44);
    await expect(page.locator(".shell-top")).toHaveScreenshot("top-stand.png", SNAPSHOT);
    const targets = page.locator(".shell-top").locator("a, button");
    const least = await leastTarget(page);
    for (const target of await targets.all()) expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(least.down);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });

  test("a song's own tuning does not change the bar: it is the same row", async ({ page }) => {
    await onPlay(page, DROP_D);
    expect(await height(page)).toBe(44);
    await expect(page.locator(".shell-top")).toHaveScreenshot("play-own-tuning.png", SNAPSHOT);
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
    await call(page, "patchShell", { screen: "practice" });
    await expect(page.getByRole("heading", { level: 1, name: "A screen" })).toBeFocused();
  });

  test("a screen without one gets a hidden h1 named for it, and the main landmark, with a visible outline, takes the focus", async ({ page }) => {
    await mount(page, { screen: "library", heading: false });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("[data-shell-heading]")).toHaveText("Songs");
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
    await call(page, "patchShell", { screen: "practice" });
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.getByRole("heading", { level: 1, name: "Practice" })).toHaveCount(1);
    const outline = await page.getByRole("main").evaluate((el) => ({ style: getComputedStyle(el).outlineStyle, width: parseFloat(getComputedStyle(el).outlineWidth) }));
    expect(outline.style).not.toBe("none");
    expect(outline.width).toBeGreaterThanOrEqual(2);
  });

  test("a change of address that leaves the screen as it is does not take the focus later", async ({ page }) => {
    await onPlay(page);
    await page.evaluate(() => void (window.location.hash = "#/play?"));
    await page.evaluate(() => void (window.location.hash = "#/play"));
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
    await nav(page).getByRole("link", { name: "Songs" }).focus();
    await call(page, "patchShell", { sound: "ready" });
    await expect(nav(page).getByRole("link", { name: "Songs" })).toBeFocused();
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
    await sheet.getByRole("button", { name: "Back up to a file" }).click();
    const path = info.outputPath("copy.gtbackup");
    await (await download).saveAs(path);
    return path;
  };
  const picker = (sheet: Locator): Locator => sheet.locator('input[type="file"]');

  test("the sentence belongs to both buttons, and the sheet says what happened and puts the focus back on Restore a backup", async ({ page }, info) => {
    await openApp(page);
    const sheet = await settings(page);
    await expect(sheet.getByText("One file with everything in it: your songs and their bookmarks, what you saved, your history, best tempos and settings.")).toBeVisible();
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
    await expect(sheet.locator(".shell-sheet-says").filter({ hasText: "Your data was replaced with copy.gtbackup." })).toHaveCount(1);
    // Said once: the sheet says it, and no large message comes up as well.
    await expect(page.locator(".op-toast p")).toHaveCount(0);

    await picker(sheet).setInputFiles({ name: "not-a-profile.json", mimeType: "application/json", buffer: Buffer.from('{"hello": 1}') });
    // A wrong file is turned down before anybody is asked to replace anything.
    await expect(sheet.locator(".op-field-error").filter({ hasText: "This is not a copy saved by Guitar Tutor, so nothing was changed." })).toBeVisible();
    await expect(picker(sheet)).toBeFocused();
  });

  test("a long file name with direction marks is cleaned, cut at 80 characters, and wraps inside the sheet", async ({ page }, info) => {
    await openApp(page);
    const sheet = await settings(page);
    const name = `${"long-name-".repeat(20)}\u202Eexe.json`;
    await picker(sheet).setInputFiles({ name, mimeType: "application/octet-stream", buffer: readFileSync(await profile(page, sheet, info)) });
    const shown = await sheet.locator(".shell-confirm bdi").textContent();
    expect([...(shown ?? "")].length).toBeLessThanOrEqual(80);
    expect(shown).not.toContain("\u202E");
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test.describe("after a crash", () => {
  test("Try again says it differently each time it fails, and puts the focus on the heading when it works", async ({ page }) => {
    await mount(page, { screen: "practice" });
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
    await mount(page, { screen: "practice", heading: false });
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

// Under 600 px wide the app shows one screen instead (CX-07, e2e/fit-shell.spec.ts); the tests here are of windows that are laid out.
test.describe("narrow windows and large text", () => {
  // Every screen, the navigation and the settings with 200% text: nothing scrolls sideways, no text is cut, and nothing sticks out of the window. What
  // lies past the window's edge is allowed only inside a box that is itself in the window and clips it (the tab's page) or scrolls it on purpose (a neck
  // named as scrolling sideways), and then all of it can be scrolled to.
  for (const size of [{ width: 1000, height: 440 }]) {
    test(`every screen and the settings at ${String(size.width)} by ${String(size.height)} with 200% text: nothing scrolls sideways or sticks out, no word is broken`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(size);
      await onPlay(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const check = async (where: string, within: string): Promise<void> => {
        await settled(page);
        const found = await page.evaluate((root) => {
          const width = window.innerWidth;
          const name = (el: Element): string => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "")} ${(el.textContent ?? "").trim().slice(0, 20)}`;
          const inWindow = (b: DOMRect): boolean => b.left >= -0.5 && b.right <= width + 0.5;
          const out: string[] = [];
          for (const el of document.querySelectorAll(`${root} *`)) {
            const b = el.getBoundingClientRect();
            // Text for screen readers only is a box of one pixel, put where it is never seen.
            if (b.width <= 1 || b.height <= 1 || inWindow(b)) continue;
            // The tab in the picture on the Practice page rolls past its edges, which cut it.
            if (el.closest(".song-picture") !== null && el.tagName !== "svg") continue;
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
      for (const screen of ["play", "practice", "library"] as const) {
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
  test("with 200% text a wide window takes the screens' narrow rules: Play's facts in two columns, the Library's rows fitting", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await onPlay(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector(".play-facts") as Element).display)).toBe("grid");
    await page.evaluate(() => void (window.location.hash = "#/library"));
    await expect(page.locator(".lib-name").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "a Library row fits the width").toBe(true);
  });

  // The header is one row where there is room for it: at 1440 and 1180 on every screen.
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1180, height: 820 },
  ]) {
    test(`the header is one row at ${String(size.width)} by ${String(size.height)} on every screen`, async ({ page }) => {
      await page.setViewportSize(size);
      await onPlay(page);
      for (const screen of ["play", "practice", "library"] as const) {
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
    // And at the top of the page it takes no more than four fifths of the window: the places wrap to a second row at this text size.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(height, "the header is no more than four fifths of the window").toBeLessThanOrEqual(288);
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
  test("is a page of its own with a title and a heading that has the focus, a way to Practice and the songs, and no harness", async ({ page }) => {
    await page.goto("/#/nowhere");
    await expect(page).toHaveTitle("Page not found | Guitar Tutor");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeFocused();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Go to Practice" })).toHaveAttribute("href", "#/practice");
    await expect(page.getByRole("link", { name: "Go to your songs" })).toHaveAttribute("href", "#/library");
    await expect(page.getByRole("link", { name: /harness|reference/i })).toHaveCount(0);
    await expect(page).toHaveScreenshot("not-found.png", { ...SNAPSHOT, clip: { x: 0, y: 0, width: 1180, height: 300 } });
  });
});

test.describe("focus and names that were off", () => {
  test("a Try again that fails again keeps the focus on Try again", async ({ page }) => {
    await mount(page, { screen: "practice" });
    await call(page, "crashScreen", true);
    const again = page.getByRole("button", { name: "Try again" });
    await again.click();
    await expect(page.getByRole("alert")).toContainText("stopped again");
    await expect(again).toBeFocused();
    await again.click();
    await expect(again).toBeFocused();
  });

  test("a screen that fails the moment it is reached is named for the address, not for the screen before it", async ({ page }) => {
    await mount(page, { screen: "play", route: "practice" });
    await call(page, "crashScreen", true);
    await expect(page.getByRole("alert")).toContainText("Practice stopped while it was being drawn.");
    await expect(page.getByRole("alert")).not.toContainText("Play");
  });

  test("after Page not found a link puts the focus on the new heading, and the first load of a page does not", async ({ page }) => {
    await page.goto("/#/library");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.goto("/#/nowhere");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeFocused();
    await page.getByRole("link", { name: "Go to your songs" }).click();
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  });
});

test.describe("sizes", () => {
  test("a short window: everything in one strip across the top", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await onPlay(page);
    await expect(page.locator(".shell")).toHaveAttribute("data-layout", "hand-landscape");
    await expect(page.locator(".shell-bottom")).toHaveCount(0);
    const top = await page.locator(".shell-top").boundingBox();
    // The top bar is 44 px with a mouse on every window (DX-01, DX-02).
    expect(top?.height).toBe(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await expect(page.locator(".shell-top")).toHaveScreenshot("top-hand-landscape.png", SNAPSHOT);
  });
});
